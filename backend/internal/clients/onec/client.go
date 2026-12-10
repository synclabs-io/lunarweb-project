package onec

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	params_client "github.com/synclabs-io/lunarweb-project/internal/clients/onec/params"
)

const maxResponseSize = 1 << 20

var ErrInvalidCredentials = errors.New("invalid credentials")

type Options struct {
	BaseURL string
	Timeout time.Duration
}

type Client struct {
	verifyURL  string
	httpClient *http.Client
}

type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("verify user API returned HTTP %d", e.StatusCode)
}

func NewClient(opts Options) (*Client, error) {
	baseURL, err := url.Parse(opts.BaseURL)
	if err != nil {
		return nil, errors.New("invalid API base URL")
	}
	if baseURL.Hostname() == "" || (baseURL.Scheme != "http" && baseURL.Scheme != "https") {
		return nil, errors.New("API base URL must have an http or https scheme and host")
	}
	if baseURL.User != nil || baseURL.RawQuery != "" || baseURL.Fragment != "" {
		return nil, errors.New("API base URL must omit credentials, query and fragment")
	}
	if opts.Timeout <= 0 {
		return nil, errors.New("API timeout must be positive")
	}

	return &Client{
		verifyURL: strings.TrimRight(baseURL.String(), "/") + "/verify-user",
		httpClient: &http.Client{
			Timeout: opts.Timeout,
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}, nil
}

func (c *Client) VerifyUser(ctx context.Context, params params_client.VerifyUserParams) (params_client.VerifyUserResult, error) {
	if strings.TrimSpace(params.Login) == "" || params.Password == "" {
		return params_client.VerifyUserResult{}, ErrInvalidCredentials
	}

	data, err := json.Marshal(params)
	if err != nil {
		return params_client.VerifyUserResult{}, fmt.Errorf("marshal verify user request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.verifyURL, bytes.NewReader(data))
	if err != nil {
		return params_client.VerifyUserResult{}, fmt.Errorf("create verify user request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return params_client.VerifyUserResult{}, fmt.Errorf("send verify user request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusUnauthorized {
		return params_client.VerifyUserResult{}, ErrInvalidCredentials
	}
	if resp.StatusCode != http.StatusOK {
		return params_client.VerifyUserResult{}, &APIError{StatusCode: resp.StatusCode}
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseSize+1))
	if err != nil {
		return params_client.VerifyUserResult{}, fmt.Errorf("read verify user response: %w", err)
	}
	if len(body) > maxResponseSize {
		return params_client.VerifyUserResult{}, errors.New("verify user response exceeds size limit")
	}

	var result params_client.VerifyUserResult
	if err := json.Unmarshal(body, &result); err != nil {
		return params_client.VerifyUserResult{}, fmt.Errorf("decode verify user response: %w", err)
	}
	if result.Exists && result.Active && strings.TrimSpace(result.EmployeeID) == "" {
		return params_client.VerifyUserResult{}, errors.New("verify user response is missing employee_id")
	}

	return result, nil
}
