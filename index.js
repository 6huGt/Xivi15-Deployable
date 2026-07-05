const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');

const TARGET_URL = 'https://xivi.zeusteam.dev';
const CONTACT_FALLBACK = 'Contact information not available';
const ipregex = /^(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.(25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;

function isValidIp(ip) {
  return typeof ip === 'string' && ipregex.test(ip);
}

function shouldBlockRequest(req) {
  const targetUrl = req.query.url;
  if (targetUrl) {
    const forwardedfor = req.headers['x-forwarded-for'];
    if (!forwardedfor || !ipregex.test(forwardedfor)) {
      return true;
    }
  }
  return false;
}

function getContact(env = process.env) {
  return env.CONTACT || env.VERCEL_BRANCH_URL || env.VERCEL_URL || CONTACT_FALLBACK;
}

function router(req) {
  if (shouldBlockRequest(req)) {
    res.end();
    return;
  }
  return TARGET_URL;
}

function setProxyHeaders(proxyReq, req) {
  const clientip = req.headers['x-forwarded-for'] || req.connection.remoteAddress;
  const proxyip = req.socket.localAddress;
  proxyReq.setHeader('X-Forwarded-For', clientip);
  proxyReq.setHeader('X-Proxy-Hostname', req.hostname);
  proxyReq.setHeader('X-Proxy-IP', proxyip);
  proxyReq.setHeader('X-Proxy-Contact', getContact());
}

function handleProxyError(err, req, res) {
  console.error('Proxy error:', err);
  res.writeHead(500, {
    'Content-Type': 'text/plain'
  });
  res.end('Something went very wrong.');
}

function logStartup(port, env = process.env) {
  if (!env.CONTACT) {
    console.warn('!!! Your Xivi reverse proxy is running without a contact method. Please set the CONTACT environment variable to your Discord username or email address. !!!');
    console.warn('!!! If you do not set a contact method, your proxy may be blocked without warning. !!!');
  } else {
    console.log(`Contact is set to: ${env.CONTACT}`);
  }
  console.log(`Xivi reverse proxy is running on port ${port} (started at ${new Date().toISOString()})`);
}

const app = express();

const proxy = createProxyMiddleware({
  changeOrigin: true,
  secure: true,
  logLevel: 'silent',
  router: router,
  onProxyReq: setProxyHeaders,
  onError: handleProxyError
});

app.use('/', proxy);

function start(port = process.env.PORT || 8080) {
  return app.listen(port, () => logStartup(port));
}

if (require.main === module) {
  start();
}

module.exports = {
  app,
  proxy,
  router,
  start,
  isValidIp,
  shouldBlockRequest,
  getContact,
  setProxyHeaders,
  handleProxyError,
  logStartup,
  TARGET_URL,
  CONTACT_FALLBACK,
  ipregex
};
