import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './services/store.service.js';
import { BookingService } from './services/booking.service.js';
import { config } from './config/config.js';
import { AppError } from './domain/errors.js';
import { createQueueToken, verifyQueueToken } from './services/token.service.js';
import { rateLimit } from './http/rate-limit.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client');
const store = await new Store().init();
const booking = new BookingService(store);
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json'};
async function body(req) { let raw=''; for await (const chunk of req) { raw += chunk; if (raw.length > 1_000_000) throw new AppError(413,'BODY_TOO_LARGE','Request body too large.'); } try { return raw ? JSON.parse(raw) : {}; } catch { throw new AppError(400,'INVALID_JSON','Request body must be valid JSON.'); } }
function send(res, status, data) { res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','access-control-allow-origin':config.allowedOrigin,'access-control-allow-headers':'content-type,x-queue-token','access-control-allow-methods':'GET,POST,OPTIONS'}); res.end(JSON.stringify(data)); }
function requireQueueToken(req, entryId, userId) { const token = req.headers['x-queue-token']; if (!verifyQueueToken(token, entryId, userId)) throw new AppError(401,'INVALID_QUEUE_TOKEN','A valid queue token is required.'); }
const server = http.createServer(async (req,res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, {'access-control-allow-origin':config.allowedOrigin,'access-control-allow-headers':'content-type,x-queue-token','access-control-allow-methods':'GET,POST,OPTIONS'}); return res.end(); }
  if (!rateLimit(req,res)) return;
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`); const p = url.pathname;
  try {
    if (p.startsWith('/api/')) {
      if (req.method === 'GET' && p === '/api/health') return send(res,200,{success:true,message:'FairQueue API is running',services:{storage:'connected',queue:'in-process demo queue'},mode:'LOCAL_DEMO'});
      if (req.method === 'GET' && p === '/api/journeys') return send(res,200,{success:true,data:store.snapshot().journeys});
      if (req.method === 'GET' && p === '/api/metrics') return send(res,200,{success:true,data:booking.metrics()});
      if (req.method === 'POST' && p === '/api/queue/join') {
        const data = await body(req); const result = await booking.join({...data,userAgent:req.headers['user-agent'] || ''});
        const token = createQueueToken(result.entry.id,result.entry.userId);
        return send(res,result.reused?200:201,{success:true,data:{...result,token}});
      }
      const statusMatch = p.match(/^\/api\/queue\/([^/]+)$/);
      if (req.method === 'GET' && statusMatch) { const userId=url.searchParams.get('userId'); if(!userId) throw new AppError(400,'USER_ID_REQUIRED','userId is required.'); requireQueueToken(req,statusMatch[1],userId); return send(res,200,{success:true,data:booking.getEntry(statusMatch[1],userId)}); }
      const payMatch = p.match(/^\/api\/bookings\/([^/]+)\/pay$/);
      if (req.method === 'POST' && payMatch) { const data=await body(req); requireQueueToken(req,data.entryId,data.userId); const result=await booking.pay({...data,bookingId:payMatch[1]}); return send(res,200,{success:true,data:result}); }
      const cancelMatch = p.match(/^\/api\/bookings\/([^/]+)\/cancel$/);
      if (req.method === 'POST' && cancelMatch) { const data=await body(req); requireQueueToken(req,data.entryId,data.userId); const result=await booking.cancel({...data,bookingId:cancelMatch[1]}); return send(res,200,{success:true,data:result}); }
      if (req.method === 'POST' && p === '/api/demo/reset') { if (process.env.ENABLE_DEMO_RESET !== 'true') throw new AppError(403,'RESET_DISABLED','Demo reset is disabled. Set ENABLE_DEMO_RESET=true locally.'); await store.reset(); return send(res,200,{success:true,message:'Demo state reset.'}); }
      throw new AppError(404,'ROUTE_NOT_FOUND','API route not found.');
    }
    const requested = p === '/' ? '/index.html' : decodeURIComponent(p);
    const file = path.resolve(root, `.${requested}`);
    if (!file.startsWith(root)) throw new AppError(403,'FORBIDDEN','Forbidden.');
    const content = await fs.readFile(file); res.writeHead(200,{'content-type':mime[path.extname(file)] || 'application/octet-stream'}); return res.end(content);
  } catch (error) {
    const status=error instanceof AppError ? error.status : 500;
    if(status===500) console.error(error);
    return send(res,status,{success:false,error:{code:error.code || 'INTERNAL_ERROR',message:error.message || 'Unexpected server error.',details:error.details}});
  }
});
const expiryTimer = setInterval(() => booking.expireAndDispatch().catch(console.error), 1000); expiryTimer.unref();
server.listen(config.port, () => console.log(`FairQueue running at http://localhost:${config.port}`));
process.on('SIGINT',()=>{clearInterval(expiryTimer);server.close(()=>process.exit(0));});
process.on('SIGTERM',()=>{clearInterval(expiryTimer);server.close(()=>process.exit(0));});
