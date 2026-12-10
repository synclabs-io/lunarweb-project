package handlers

import (
	"sync"
	"time"

	"github.com/gorilla/websocket"
	params_handler "github.com/synclabs-io/lunarweb-project/internal/handlers/params"
	params_repository "github.com/synclabs-io/lunarweb-project/internal/repositories/cache/params"
)

const (
	webSocketWriteTimeout = 10 * time.Second
	webSocketPongTimeout  = 60 * time.Second
	webSocketPingInterval = 20 * time.Second
)

type webSocketClient struct {
	conn    *websocket.Conn
	session params_repository.SessionParams
	send    chan params_handler.WebSocketEvent
	done    chan struct{}
	once    sync.Once
}

func (c *webSocketClient) close() {
	c.once.Do(func() {
		close(c.done)
		_ = c.conn.Close()
	})
}

func (c *webSocketClient) offer(event params_handler.WebSocketEvent) {
	select {
	case <-c.done:
		return
	default:
	}
	select {
	case c.send <- event:
	case <-c.done:
	default:
		// A slow client can reconnect and recover its state from Redis.
		c.close()
	}
}

func (c *webSocketClient) writeLoop() {
	defer c.close()
	ping := time.NewTicker(webSocketPingInterval)
	defer ping.Stop()
	expiry := time.NewTimer(time.Until(c.session.ExpiresAt))
	defer expiry.Stop()

	for {
		select {
		case <-c.done:
			return
		case <-expiry.C:
			_ = c.conn.WriteControl(websocket.CloseMessage,
				websocket.FormatCloseMessage(websocket.ClosePolicyViolation, "session expired"),
				time.Now().Add(webSocketWriteTimeout))
			return
		case event := <-c.send:
			if !time.Now().Before(c.session.ExpiresAt) {
				return
			}
			if err := c.conn.SetWriteDeadline(time.Now().Add(webSocketWriteTimeout)); err != nil {
				return
			}
			if err := c.conn.WriteJSON(event); err != nil {
				return
			}
		case <-ping.C:
			if err := c.conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(webSocketWriteTimeout)); err != nil {
				return
			}
		}
	}
}
