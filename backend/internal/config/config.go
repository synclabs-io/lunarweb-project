package config

import (
	"errors"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/caarlos0/env/v11"
	"github.com/joho/godotenv"
)

type Config struct {
	HTTP    HTTPConfig    `envPrefix:"HTTP_"`
	Redis   RedisConfig   `envPrefix:"REDIS_"`
	OneC    OneCConfig    `envPrefix:"ONEC_"`
	Session SessionConfig `envPrefix:"SESSION_"`
	Log     LogConfig     `envPrefix:"LOG_"`
	Admin   AdminConfig   `envPrefix:"ADMIN_"`
}

type HTTPConfig struct {
	Addr string `env:"ADDR,notEmpty" envDefault:":8080"`
}

type RedisConfig struct {
	Addr         string        `env:"ADDR,notEmpty" envDefault:"localhost:6379"`
	Password     string        `env:"PASSWORD"`
	DB           int           `env:"DB" envDefault:"0"`
	MaxRetries   int           `env:"MAX_RETRIES" envDefault:"3"`
	DialTimeout  time.Duration `env:"DIAL_TIMEOUT" envDefault:"5s"`
	ReadTimeout  time.Duration `env:"READ_TIMEOUT" envDefault:"5s"`
	WriteTimeout time.Duration `env:"WRITE_TIMEOUT" envDefault:"5s"`
	PoolSize     int           `env:"POOL_SIZE" envDefault:"10"`
}

type OneCConfig struct {
	BaseURL string        `env:"BASE_URL,required,notEmpty"`
	Timeout time.Duration `env:"TIMEOUT" envDefault:"5s"`
}

type SessionConfig struct {
	TTL          time.Duration `env:"TTL" envDefault:"24h"`
	CookieSecure bool          `env:"COOKIE_SECURE" envDefault:"true"`
}

type LogConfig struct {
	Level slog.Level `env:"LEVEL" envDefault:"INFO"`
}

type AdminConfig struct {
	Login    string `env:"LOGIN,required,notEmpty"`
	Password string `env:"PASSWORD,required,notEmpty"`
}

// Load reads .env from the working directory, then parses the environment.
// Existing environment variables take precedence over values from .env.
func Load() (*Config, error) {
	if err := godotenv.Load(); err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("load .env: %w", err)
	}

	var cfg Config
	if err := env.Parse(&cfg); err != nil {
		return nil, fmt.Errorf("parse config: %w", err)
	}
	if err := cfg.validate(); err != nil {
		return nil, fmt.Errorf("validate config: %w", err)
	}
	return &cfg, nil
}

func (c Config) validate() error {
	for _, setting := range []struct {
		name  string
		value time.Duration
	}{
		{"REDIS_DIAL_TIMEOUT", c.Redis.DialTimeout},
		{"REDIS_READ_TIMEOUT", c.Redis.ReadTimeout},
		{"REDIS_WRITE_TIMEOUT", c.Redis.WriteTimeout},
		{"ONEC_TIMEOUT", c.OneC.Timeout},
		{"SESSION_TTL", c.Session.TTL},
	} {
		if setting.value <= 0 {
			return fmt.Errorf("%s must be positive", setting.name)
		}
	}
	return nil
}
