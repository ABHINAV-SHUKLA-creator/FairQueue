/** Redis Lua scripts: each script is atomic on one Redis primary. */
export const ENQUEUE = `
local existing = redis.call('HGET', KEYS[4], ARGV[2])
if existing then return cjson.encode({sequence=0, entryId=existing, reused=true}) end
local seq = redis.call('INCR', KEYS[2])
redis.call('ZADD', KEYS[1], seq, ARGV[1])
redis.call('HSET', KEYS[3], ARGV[1], cjson.encode({userId=ARGV[2], joinedAt=ARGV[3], sequence=seq, status='WAITING'}))
redis.call('HSET', KEYS[4], ARGV[2], ARGV[1])
return cjson.encode({sequence=seq, entryId=ARGV[1], reused=false})
`;

export const CLAIM_NEXT = `
local candidate = redis.call('ZRANGE', KEYS[1], 0, 0)
if #candidate == 0 then return nil end
redis.call('ZREM', KEYS[1], candidate[1])
local raw = redis.call('HGET', KEYS[2], candidate[1])
if not raw then return nil end
local entry = cjson.decode(raw)
if entry.status ~= 'WAITING' then return nil end
entry.status = 'CLAIMING'
entry.claimedAt = ARGV[1]
redis.call('HSET', KEYS[2], candidate[1], cjson.encode(entry))
redis.call('ZADD', KEYS[3], tonumber(ARGV[2]), candidate[1])
return candidate[1]
`;

export const REQUEUE_FRONT = `
local raw = redis.call('HGET', KEYS[2], ARGV[1])
if not raw then return 0 end
local entry = cjson.decode(raw)
if entry.status ~= 'CLAIMING' then return 0 end
entry.status = 'WAITING'
entry.claimedAt = nil
redis.call('HSET', KEYS[2], ARGV[1], cjson.encode(entry))
redis.call('ZREM', KEYS[3], ARGV[1])
redis.call('ZADD', KEYS[1], entry.sequence, ARGV[1])
return 1
`;

export const SET_ENTRY_STATE = `
local raw = redis.call('HGET', KEYS[1], ARGV[1])
if not raw then return 0 end
local entry = cjson.decode(raw)
entry.status = ARGV[2]
if ARGV[3] ~= '' then entry.bookingId = ARGV[3] end
redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(entry))
redis.call('ZREM', KEYS[2], ARGV[1])
redis.call('ZREM', KEYS[4], ARGV[1])
if entry.status == 'ADMITTED' then redis.call('SADD', KEYS[5], ARGV[1]) else redis.call('SREM', KEYS[5], ARGV[1]) end
if entry.status == 'PAYMENT_FAILED' or entry.status == 'EXPIRED' or entry.status == 'CANCELLED' or entry.status == 'REJECTED' then
  if redis.call('HGET', KEYS[3], entry.userId) == ARGV[1] then redis.call('HDEL', KEYS[3], entry.userId) end
end
return 1
`;

export const ACQUIRE_DISPATCH_LOCK = `
if redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) then return 1 else return 0 end
`;
export const RELEASE_DISPATCH_LOCK = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end
`;

export const RENEW_DISPATCH_LOCK = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], ARGV[2]) else return 0 end
`;
