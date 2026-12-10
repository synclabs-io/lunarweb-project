-- name: CreateSigningChallenge :exec
INSERT INTO signing_challenges(id,external_id,user_id,content,expires_at) VALUES($1,$2,$3,$4,$5);

-- name: GetSigningChallenge :one
SELECT * FROM signing_challenges WHERE id=$1;

-- name: GetConfirmation :one
SELECT * FROM confirmations WHERE external_id=$1;

-- name: CreateConfirmation :one
INSERT INTO confirmations(external_id,id,user_id,challenge_id,thumbprint,signature,signed_content,signed_at)
VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *;

-- name: ListPendingConfirmations :many
SELECT * FROM confirmations WHERE delivered_at IS NULL AND next_attempt_at <= now()
ORDER BY next_attempt_at LIMIT 20;

-- name: MarkConfirmationDelivered :exec
UPDATE confirmations SET delivered_at=now(), last_error='' WHERE external_id=$1;

-- name: MarkConfirmationFailed :exec
UPDATE confirmations SET attempts=attempts+1,
next_attempt_at=now() + (LEAST(power(2,LEAST(attempts+1,8)),300) * interval '1 second'),
last_error=$2 WHERE external_id=$1 AND delivered_at IS NULL;
