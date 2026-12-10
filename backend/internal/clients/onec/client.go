package onec

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	params_client "github.com/synclabs-io/lunarweb-project/internal/clients/onec/params"
)

const maxResponseSize = 1 << 20

type Options struct {
	BaseURL string
	Timeout time.Duration
	Token   string
}

type Client struct {
	verifyURL  string
	baseURL    string
	httpClient *http.Client
	token      string
}

type APIError struct {
	StatusCode int
}

func (e *APIError) Error() string {
	return fmt.Sprintf("gateway API returned HTTP %d", e.StatusCode)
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
		baseURL:   strings.TrimRight(baseURL.String(), "/"),
		verifyURL: strings.TrimRight(baseURL.String(), "/") + "/integrations/1c/v1/employees/lookup",
		token:     opts.Token,
		httpClient: &http.Client{
			Timeout: opts.Timeout,
			CheckRedirect: func(req *http.Request, via []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}, nil
}

func (c *Client) VerifyUser(ctx context.Context, params params_client.VerifyUserParams) (params_client.VerifyUserResult, error) {
	if strings.TrimSpace(params.EmployeeID) == "" {
		return params_client.VerifyUserResult{}, errors.New("employee_id is required")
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
	req.Header.Set("Authorization", "Bearer "+c.token)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return params_client.VerifyUserResult{}, fmt.Errorf("send verify user request: %w", err)
	}
	defer resp.Body.Close()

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
	if result.EmployeeID != params.EmployeeID {
		return params_client.VerifyUserResult{}, errors.New("employee lookup response does not match request")
	}

	return result, nil
}

func (c *Client) SendConfirmation(ctx context.Context, params params_client.ConfirmationParams) error {
	externalID, err := uuid.Parse(params.ExternalID)
	if err != nil {
		return fmt.Errorf("invalid confirmation external ID: %w", err)
	}
	data, err := json.Marshal(params)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/integrations/1c/v1/assignments/"+externalID.String()+"/confirmation", bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.token)
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("send confirmation: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return &APIError{StatusCode: resp.StatusCode}
	}
	var result struct {
		Status     string `json:"status"`
		ExternalID string `json:"externalId"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxResponseSize)).Decode(&result); err != nil {
		return err
	}
	if result.Status != "saved" || result.ExternalID != externalID.String() {
		return fmt.Errorf("invalid confirmation acknowledgment")
	}
	return nil
}
