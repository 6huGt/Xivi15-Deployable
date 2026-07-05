const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');

const app = express();

const proxy = createProxyMiddleware({
  changeOrigin: true,
  secure: true,
  logLevel: 'silent',
  router: function(req) {
    const targetUrl = req.query.url;
    if (targetUrl) {
      const forwardedfor = req.headers['x-forwarded-for'];
      const ipregex = /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;
      if (!forwardedfor || !ipregex.test(forwardedfor)) {
        const error = new Error('Invalid or missing X-Forwarded-For header');
        error.statusCode = 403;
        throw error;
      }
    }
    return 'https://xivi.zeusteam.dev';
  },
  onProxyReq: (proxyReq, req, res) => {
    const clientip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    const proxyip = req.socket.localAddress;
    proxyReq.setHeader('X-Forwarded-For', clientip);
    proxyReq.setHeader('X-Proxy-Hostname', req.hostname);
    proxyReq.setHeader('X-Proxy-IP', proxyip);
    proxyReq.setHeader('X-Proxy-Contact', process.env.CONTACT || process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL || 'Contact information not available');
  },
  onError: (err, req, res) => {
    console.error('Proxy error:', err.message);
    const statusCode = err.statusCode || 500;
    if (!res.headersSent) {
      res.writeHead(statusCode, {
        'Content-Type': 'text/plain'
      });
      res.end(statusCode === 403 ? 'Forbidden: Invalid request origin.' : 'Something went very wrong.');
    }
  }
});

app.use('/', proxy);

app.use((err, req, res, next) => {
  console.error('Unhandled application error:', err.message);
  if (!res.headersSent) {
    res.status(err.statusCode || 500).send('Internal server error.');
  }
});

const port = process.env.PORT || 8080;
const server = app.listen(port, () => {
  if (!process.env.CONTACT) {
    console.warn('!!! Your Xivi reverse proxy is running without a contact method. Please set the CONTACT environment variable to your Discord username or email address. !!!');
    console.warn('!!! If you do not set a contact method, your proxy may be blocked without warning. !!!');
  } else {
    console.log(`Contact is set to: ${process.env.CONTACT}`);
  }
  console.log(`Xivi reverse proxy is running on port ${port} (started at ${new Date().toISOString()})`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Please choose a different port.`);
  } else {
    console.error('Server failed to start:', err.message);
  }
  process.exit(1);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err.message);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
  process.exit(1);
});