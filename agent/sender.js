// agent/sender.js — Batch event sender to the monitor server
'use strict';

const axios = require('axios');

const BATCH_SIZE     = 20;      // flush when buffer hits this many events
const MIN_BATCH      = 10;      // also flush if buffer >= MIN_BATCH AND timer fires
const FLUSH_INTERVAL = 30000;   // flush every 30 seconds (reduces server load)

class EventSender {
  constructor({ serverUrl, token, username }) {
    this.serverUrl  = serverUrl.replace(/\/$/, '');
    this.token      = token;
    this.username   = username;
    this.buffer     = [];
    this.flushTimer = null;
    this.isFlushing = false;
    this.stats      = { sent: 0, failed: 0, queued: 0 };
  }

  /** Start the periodic flush timer */
  start() {
    this.flushTimer = setInterval(() => {
      if (this.buffer.length >= MIN_BATCH) {
        this._flush();
      }
    }, FLUSH_INTERVAL);
    if (this.flushTimer.unref) this.flushTimer.unref();
    console.log(`[Sender] Started. Batch=${BATCH_SIZE}, flush every ${FLUSH_INTERVAL / 1000}s to ${this.serverUrl}`);
  }

  /** Stop sender and flush remaining events */
  async stop() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.buffer.length > 0) {
      await this._flush();
    }
  }

  /** Add an event to the buffer */
  push(event) {
    this.buffer.push(event);
    this.stats.queued = this.buffer.length;

    // Flush immediately when batch is full
    if (this.buffer.length >= BATCH_SIZE) {
      this._flush();
    }
  }

  getStats() {
    return { ...this.stats, buffered: this.buffer.length };
  }

  /** Send buffered events to server */
  async _flush() {
    if (this.isFlushing || this.buffer.length === 0) return;
    this.isFlushing = true;

    const batch = this.buffer.splice(0, BATCH_SIZE);
    this.stats.queued = this.buffer.length;

    try {
      await axios.post(`${this.serverUrl}/api/traffic`, { events: batch }, {
        headers: {
          'x-api-token': this.token,
          'Content-Type': 'application/json'
        },
        timeout: 15000
      });
      this.stats.sent += batch.length;
    } catch (err) {
      this.stats.failed += batch.length;
      // Put failed events back (up to 200 to avoid unbounded growth)
      if (this.buffer.length < 200) {
        this.buffer.unshift(...batch);
      }
      // Log only non-network errors to avoid log spam
      const code = err?.response?.status;
      if (code && code !== 429 && code !== 503) {
        console.error(`[Sender] Flush failed (${code}):`, err?.response?.data?.error || err.message);
      }
    } finally {
      this.isFlushing = false;
    }
  }
}

module.exports = { EventSender };
