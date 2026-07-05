const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { createProxyMiddleware } = require('http-proxy-middleware');

const app = express();

app.set('trust proxy', 1);

app.use(helmet({
  contentSecurityPolicy: false,
}));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

const proxy = createProxyMiddleware({
  changeOrigin: true,
  secure: true,
  logLevel: 'silent',
  router: function(req) {
    return 'https://xivi.zeusteam.dev';
  },
  onProxyReq: (proxyReq, req, res) => {
    const clientip = req.ip || req.connection.remoteAddress;
    const proxyip = req.socket.localAddress;
    proxyReq.setHeader('X-Forwarded-For', clientip);
    proxyReq.setHeader('X-Proxy-Hostname', req.hostname);
    proxyReq.setHeader('X-Proxy-IP', proxyip);
    proxyReq.setHeader('X-Proxy-Contact', process.env.CONTACT || process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || 'Contact information not available');
  },
  onError: (err, req, res) => {
    console.error('Proxy error:', err.message);
    res.writeHead(500, {
      'Content-Type': 'text/plain'
    });
    res.end('Something went very wrong.');
  }
});

app.use('/', proxy);
const port = process.env.PORT || 8080;
app.listen(port, () => {
  if (!process.env.CONTACT) {
    console.warn('!!! Your Xivi reverse proxy is running without a contact method. Please set the CONTACT environment variable to your Discord username or email address. !!!');
    console.warn('!!! If you do not set a contact method, your proxy may be blocked without warning. !!!');
  } else {
    console.log(`Contact is set to: ${process.env.CONTACT}`);
  }
  console.log(`Xivi reverse proxy is running on port ${port} (started at ${new Date().toISOString()})`);
});
