-- KEYS: product:<uuid>, product_slugs, stock:<productId>.
-- ARGV: projected JSON; the demo seed also supplies its available stock.
-- An empty document retires a key previously owned by the demo seed.
local key, index = KEYS[1], KEYS[2]
local raw = redis.call('JSON.GET', key, '$.version', '$.slug', '$.status')
local before = raw and cjson.decode(raw)
local version = before and before['$.version'][1] or 0
local old_slug = before and before['$.slug'][1]
local old_member = old_slug and (old_slug .. '|' .. key)

if ARGV[1] == '' then
    if version > 0 then return 0 end
    if old_member then redis.call('ZREM', index, old_member) end
    redis.call('DEL', key, KEYS[3])
    return 1
end

local doc = cjson.decode(ARGV[1])
local incoming = doc.version or 0
if incoming < version then return 0 end
if doc.id ~= key or type(doc.slug) ~= 'string' or not doc.slug:match('^[a-z0-9][a-z0-9%-]*$') then
    return redis.error_reply('Invalid product identity')
end
local write = not before or incoming > version or incoming == 0
local slug = write and doc.slug or old_slug
local status = write and doc.status or before['$.status'][1]
local member = slug .. '|' .. key
if status == 'active' then
    local found = redis.call('ZRANGEBYLEX', index, '[' .. slug .. '|', '+', 'LIMIT', 0, 1)[1]
    if found and found ~= member and found:sub(1, #slug + 1) == slug .. '|' then
        return redis.error_reply('Product slug already in use')
    end
end
if write then
    if version > 0 and old_slug ~= slug then return redis.error_reply('Product slug is immutable') end
    redis.call('JSON.SET', key, '$', ARGV[1])
    if ARGV[2] then redis.call('SET', KEYS[3], ARGV[2]) end
    if old_member and old_member ~= member then redis.call('ZREM', index, old_member) end
end
if status == 'active' then redis.call('ZADD', index, 0, member)
else redis.call('ZREM', index, member) end
return write and 1 or 0
