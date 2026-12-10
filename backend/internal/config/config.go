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
	Kafka       KafkaConfig       `envPrefix:"KAFKA_"`
	Signature   SignatureConfig   `envPrefix:"SIGNATURE_"`
	HTTP        HTTPConfig        `envPrefix:"HTTP_"`
	Redis       RedisConfig       `envPrefix:"REDIS_"`
	OneC        OneCConfig        `envPrefix:"ONEC_"`
	Session     SessionConfig     `envPrefix:"SESSION_"`
	Log         LogConfig         `envPrefix:"LOG_"`
	Admin       AdminConfig       `envPrefix:"ADMIN_"`
	Database    DatabaseConfig    `envPrefix:"DATABASE_"`
	Integration IntegrationConfig `envPrefix:"INTEGRATION_"`
}

type HTTPConfig struct {
	Addr           string   `env:"ADDR,notEmpty" envDefault:":8080"`
	AllowedOrigins []string `env:"ALLOWED_ORIGINS" envDefault:"http://localhost:5173,http://127.0.0.1:5173"`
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
	BaseURL       string        `env:"BASE_URL,required,notEmpty"`
	Timeout       time.Duration `env:"TIMEOUT" envDefault:"5s"`
	Token         string        `env:"TOKEN,required,notEmpty"`
	CheckEmployee bool          `env:"CHECK_EMPLOYEE" envDefault:"false"`
}

type DatabaseConfig struct {
	URL string `env:"URL,required,notEmpty"`
}

type IntegrationConfig struct {
	Token string `env:"TOKEN,required,notEmpty"`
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
	if c.Kafka.Enabled && (len(c.Kafka.Brokers) == 0 || c.Kafka.MaxBytes <= 0) {
		return errors.New("Kafka brokers and positive max bytes are required")
	}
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

type KafkaConfig struct {
	Enabled  bool     `env:"ENABLED" envDefault:"true"`
	Brokers  []string `env:"BROKERS" envDefault:"127.0.0.1:9092"`
	Topic    string   `env:"TOPIC,notEmpty" envDefault:"signing_requests"`
	Group    string   `env:"GROUP,notEmpty" envDefault:"lunarweb-backend"`
	MaxBytes int32    `env:"MAX_BYTES" envDefault:"20971520"`
}

type SignatureConfig struct {
	Binary       string            `env:"OPENSSL_BINARY,notEmpty" envDefault:"openssl"`
	Certificates map[string]string `env:"CERTIFICATES"`
}
