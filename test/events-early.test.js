'use strict';

// Packets held for jobs not yet adopted: a packet over the cap leaves nothing behind.

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEventHub } = require('../src/events');

test('early packets: a dropped packet creates no entry', () => {
  const hub = createEventHub();
  const order = [];
  hub.onAny((p) => order.push(p.jobId + ' ' + p.event));
  const send = (jobId, event, seq) => hub.intake({ feature: 'f', event, jobId, seq, data: {} });
  hub.beginStart();
  for (let seq = 1; seq <= 1000; seq++) send('a', 'progress', seq);
  send('b', 'progress', 1); // over the cap: dropped
  send('c', 'done', 1);
  send('b', 'done', 2);
  hub.endStart();
  // Jobs are released in the order their first held packet arrived.
  assert.deepStrictEqual(order.slice(1000), ['c done', 'b done']);
});
