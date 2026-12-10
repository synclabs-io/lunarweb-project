package signature

import (
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/hex"
	"encoding/pem"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	domain_errors "github.com/synclabs-io/lunarweb-project/internal/domain/errors"
	params_service "github.com/synclabs-io/lunarweb-project/internal/services/params"
	params_signature "github.com/synclabs-io/lunarweb-project/internal/signature/params"
)

type certificate struct {
	pem        []byte
	thumbprint string
}

type OpenSSL struct {
	binary       string
	certificates map[string]certificate
}

func NewOpenSSL(opts params_signature.Options) (*OpenSSL, error) {
	binary, err := exec.LookPath(opts.Binary)
	if err != nil {
		return nil, fmt.Errorf("find signature verifier: %w", err)
	}
	v := &OpenSSL{binary: binary, certificates: make(map[string]certificate)}
	for employee, path := range opts.Certificates {
		data, err := os.ReadFile(path)
		if err != nil {
			return nil, fmt.Errorf("read employee certificate: %w", err)
		}
		block, rest := pem.Decode(data)
		if block == nil || block.Type != "CERTIFICATE" || len(bytes.TrimSpace(rest)) != 0 {
			return nil, fmt.Errorf("employee %s needs exactly one PEM certificate", employee)
		}
		hash := sha1.Sum(block.Bytes)
		v.certificates[employee] = certificate{pem: data, thumbprint: hex.EncodeToString(hash[:])}
	}
	return v, nil
}

func (v *OpenSSL) Available(employee string) bool {
	_, ok := v.certificates[employee]
	return ok
}

func (v *OpenSSL) Verify(ctx context.Context, params params_service.SignatureVerifyParams) error {
	cert, ok := v.certificates[params.EmployeeNumber]
	if !ok {
		return domain_errors.ErrSignatureUnavailable
	}
	if !strings.EqualFold(params.Thumbprint, cert.thumbprint) {
		return domain_errors.ErrInvalidSignature
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	dir, err := os.MkdirTemp("", "lunarweb-signature-")
	if err != nil {
		return fmt.Errorf("signature temporary directory: %w", err)
	}
	defer os.RemoveAll(dir)
	for name, data := range map[string][]byte{"signature.der": params.Signature, "content": []byte(params.Content), "employee.pem": cert.pem} {
		if err := os.WriteFile(filepath.Join(dir, name), data, 0600); err != nil {
			return err
		}
	}
	// The operator-provided leaf is the trust anchor and the only eligible signer.
	// OpenSSL checks the signature, signed attributes, certificate dates and exact binary content.
	args := []string{"cms", "-verify", "-binary", "-inform", "DER",
		"-in", filepath.Join(dir, "signature.der"),
		"-nointern", "-certfile", filepath.Join(dir, "employee.pem"),
		"-CAfile", filepath.Join(dir, "employee.pem"), "-no-CApath", "-no-CAstore", "-partial_chain", "-purpose", "any",
		"-out", filepath.Join(dir, "verified")}
	output, err := exec.CommandContext(ctx, v.binary, args...).CombinedOutput()
	// Attached CMS must be checked against its embedded content. Supplying -content
	// unconditionally would override that content and hide modifications to the CMS container.
	if err != nil && bytes.Contains(bytes.ToLower(output), []byte("no content")) {
		args = append(args, "-content", filepath.Join(dir, "content"))
		output, err = exec.CommandContext(ctx, v.binary, args...).CombinedOutput()
	}

	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		if bytes.Contains(bytes.ToLower(output), []byte("unsupported")) {
			return domain_errors.ErrSignatureUnavailable
		}
		return domain_errors.ErrInvalidSignature
	}
	content, err := os.ReadFile(filepath.Join(dir, "verified"))
	if err != nil {
		return err
	}
	if !bytes.Equal(content, []byte(params.Content)) {
		return domain_errors.ErrInvalidSignature
	}
	return nil
}
