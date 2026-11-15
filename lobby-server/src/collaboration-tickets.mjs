import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
const hash = value => createHash('sha256').update(value).digest();
export function createCollaborationTickets({ secret, now = Date.now, limit = 1000 } = {}) {
  const tickets = new Map();
  return {
    issue(user, metadata = {}) {
      const time = now();
      for (const [key, value] of tickets) if (value.expiresAt <= time) tickets.delete(key);
      if (tickets.size >= limit) throw Object.assign(new Error('Too many collaboration tickets'), { status: 429, code: 'TICKET_LIMIT' });
      const creationKey = randomBytes(32).toString('base64url'), expiresAt = time + 60000;
      tickets.set(hash(creationKey).toString('hex'), { user: { ...user }, sessionHash: metadata.sessionHash, expiresAt });
      return { creationKey, expiresAt };
    },
    consume(ticket, provided) {
      if (!secret || typeof provided !== 'string' || !timingSafeEqual(hash(provided), hash(secret))) return null;
      if (typeof ticket !== 'string' || ticket.length > 128) return null;
      const key = hash(ticket).toString('hex'), entry = tickets.get(key);
      tickets.delete(key);
      if (!entry || entry.expiresAt <= now()) return null;
      return { user: entry.user, sessionHash: entry.sessionHash };
    },
    close() { tickets.clear(); }
  };
}
