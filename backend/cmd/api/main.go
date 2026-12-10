package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/synclabs-io/lunarweb-project/internal/cache"
	"github.com/synclabs-io/lunarweb-project/internal/clients/onec"
	"github.com/synclabs-io/lunarweb-project/internal/config"
	"github.com/synclabs-io/lunarweb-project/internal/consumers/kafka"
	params_kafka "github.com/synclabs-io/lunarweb-project/internal/consumers/kafka/params"
	"github.com/synclabs-io/lunarweb-project/internal/database"
	"github.com/synclabs-io/lunarweb-project/internal/handlers"
	params_handler "github.com/synclabs-io/lunarweb-project/internal/handlers/params"
	auth "github.com/synclabs-io/lunarweb-project/internal/middleware"
	cache_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache"
	postgres_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/postgres"
	"github.com/synclabs-io/lunarweb-project/internal/services"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
	"github.com/synclabs-io/lunarweb-project/internal/signature"
	params_signature "github.com/synclabs-io/lunarweb-project/internal/signature/params"
	"github.com/synclabs-io/lunarweb-project/internal/workers"
)

func main() {
	if err := run(); err != nil {
		slog.Error("Application failed", "error", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: cfg.Log.Level}))
	slog.SetDefault(logger)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool, err := database.NewPostgres(ctx, cfg.Database.URL)
	if err != nil {
		return fmt.Errorf("initialize PostgreSQL: %w", err)
	}
	defer pool.Close()

	redisClient, err := cache.NewRedisClient(&cache.RedisOpts{
		Addr:         cfg.Redis.Addr,
		Password:     cfg.Redis.Password,
		DB:           cfg.Redis.DB,
		MaxRetries:   cfg.Redis.MaxRetries,
		DialTimeout:  cfg.Redis.DialTimeout,
		ReadTimeout:  cfg.Redis.ReadTimeout,
		WriteTimeout: cfg.Redis.WriteTimeout,
		PoolSize:     cfg.Redis.PoolSize,
	})
	if err != nil {
		return fmt.Errorf("initialize Redis: %w", err)
	}
	defer func() {
		if err := redisClient.Close(); err != nil {
			logger.Error("Redis close failed", "error", err)
		}
	}()

	onecClient, err := onec.NewClient(onec.Options{
		BaseURL: cfg.OneC.BaseURL,
		Timeout: cfg.OneC.Timeout,
		Token:   cfg.OneC.Token,
	})
	if err != nil {
		return fmt.Errorf("initialize Python API client: %w", err)
	}
	sessionRepository := cache_repository.NewSessionRepository(redisClient, &cache_repository.SessionOpts{
		SessionTTL: cfg.Session.TTL,
	})
	userRepository := postgres_repository.NewUserRepository(pool)
	assignmentRepository := postgres_repository.NewAssignmentRepository(pool)

	userService := services.NewUserService(
		onecClient,
		sessionRepository,
		userRepository,
		params_service.UserServiceOptions{
			Admin: params_service.AdminCredentials{
				Login:    cfg.Admin.Login,
				Password: cfg.Admin.Password,
			},
			CheckEmployee: cfg.OneC.CheckEmployee,
		},
		logger,
	)
	verifier, err := signature.NewOpenSSL(params_signature.Options{Binary: cfg.Signature.Binary, Certificates: cfg.Signature.Certificates})
	if err != nil {
		return err
	}
	assignmentService := services.NewAssignmentService(assignmentRepository, verifier, logger)
	delivery := workers.NewConfirmationDelivery(assignmentRepository, onecClient, logger)
	var consumer *kafka.AssignmentConsumer
	if cfg.Kafka.Enabled {
		consumer, err = kafka.NewAssignmentConsumer(params_kafka.Options{Brokers: cfg.Kafka.Brokers, Topic: cfg.Kafka.Topic, Group: cfg.Kafka.Group, MaxBytes: cfg.Kafka.MaxBytes}, assignmentService, logger)
		if err != nil {
			return fmt.Errorf("initialize Kafka consumer: %w", err)
		}
		defer consumer.Close()
	}

	userHandler, err := handlers.NewUserHandler(userService, params_handler.UserHandlerOptions{
		SessionTTL:   cfg.Session.TTL,
		CookieSecure: cfg.Session.CookieSecure,
	})
	if err != nil {
		return fmt.Errorf("initialize user handler: %w", err)
	}
	portalHandler := handlers.NewPortalHandler(userService, sessionRepository, assignmentService, params_handler.UserHandlerOptions{SessionTTL: cfg.Session.TTL, CookieSecure: cfg.Session.CookieSecure}, cfg.HTTP.AllowedOrigins)
	integrationHandler := handlers.NewIntegrationHandler(userService, cfg.Integration.Token)

	router := chi.NewRouter()
	router.Use(middleware.RequestID, middleware.Recoverer)
	router.Group(func(r chi.Router) {
		r.Use(auth.OriginProtection(cfg.HTTP.AllowedOrigins))
		userHandler.RegisterRoutes(r)
	})
	portalHandler.RegisterRoutes(router)
	integrationHandler.RegisterRoutes(router)

	server := &http.Server{
		Addr:              cfg.HTTP.Addr,
		Handler:           router,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
		ErrorLog:          slog.NewLogLogger(logger.Handler(), slog.LevelError),
	}
	listener, err := net.Listen("tcp", server.Addr)
	if err != nil {
		return fmt.Errorf("listen HTTP: %w", err)
	}
	defer server.Close()

	serveErrors := make(chan error, 1)
	go func() {
		serveErrors <- server.Serve(listener)
	}()
	workerCtx, cancelWorkers := context.WithCancel(ctx)
	var workerGroup sync.WaitGroup
	workerGroup.Go(func() { delivery.Run(workerCtx) })
	if consumer != nil {
		workerGroup.Go(func() { consumer.Run(workerCtx) })
	}
	defer func() { cancelWorkers(); workerGroup.Wait() }()
	logger.Info("HTTP server started", "addr", listener.Addr().String())

	select {
	case err := <-serveErrors:
		return fmt.Errorf("serve HTTP: %w", err)
	case <-ctx.Done():
		stop()
	}

	logger.Info("Application shutting down")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("shutdown HTTP: %w", err)
	}
	if err := <-serveErrors; !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("serve HTTP: %w", err)
	}
	logger.Info("Application stopped")
	return nil
}
