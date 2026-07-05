const {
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
} = require('./index');

describe('isValidIp', () => {
  test('accepts a well-formed IPv4 address', () => {
    expect(isValidIp('192.168.0.1')).toBe(true);
    expect(isValidIp('8.8.8.8')).toBe(true);
    expect(isValidIp('255.255.255.255')).toBe(true);
    expect(isValidIp('0.0.0.0')).toBe(true);
  });

  test('rejects octets greater than 255', () => {
    expect(isValidIp('256.1.1.1')).toBe(false);
    expect(isValidIp('999.999.999.999')).toBe(false);
  });

  test('rejects malformed strings', () => {
    expect(isValidIp('192.168.0')).toBe(false);
    expect(isValidIp('not.an.ip.addr')).toBe(false);
    expect(isValidIp('192.168.0.1 ')).toBe(false);
    expect(isValidIp('')).toBe(false);
  });

  test('rejects non-string input', () => {
    expect(isValidIp(undefined)).toBe(false);
    expect(isValidIp(null)).toBe(false);
    expect(isValidIp(12345)).toBe(false);
    expect(isValidIp(['192.168.0.1'])).toBe(false);
  });
});

describe('shouldBlockRequest', () => {
  test('allows requests without a url query parameter', () => {
    const req = { query: {}, headers: {} };
    expect(shouldBlockRequest(req)).toBe(false);
  });

  test('allows a url request with a valid x-forwarded-for header', () => {
    const req = {
      query: { url: 'https://example.com' },
      headers: { 'x-forwarded-for': '203.0.113.7' }
    };
    expect(shouldBlockRequest(req)).toBe(false);
  });

  test('blocks a url request with no x-forwarded-for header', () => {
    const req = { query: { url: 'https://example.com' }, headers: {} };
    expect(shouldBlockRequest(req)).toBe(true);
  });

  test('blocks a url request with an invalid x-forwarded-for header', () => {
    const req = {
      query: { url: 'https://example.com' },
      headers: { 'x-forwarded-for': 'not-an-ip' }
    };
    expect(shouldBlockRequest(req)).toBe(true);
  });
});

describe('router', () => {
  test('returns the Xivi target URL for allowed requests', () => {
    const req = { query: {}, headers: {} };
    expect(router(req)).toBe(TARGET_URL);
  });

  test('returns the target when a valid forwarded-for is supplied with a url', () => {
    const req = {
      query: { url: 'https://example.com' },
      headers: { 'x-forwarded-for': '203.0.113.7' }
    };
    expect(router(req)).toBe(TARGET_URL);
  });

  // Documents current behavior: the block branch references an out-of-scope
  // `res`, so blocked requests throw a ReferenceError instead of ending cleanly.
  test('throws on the blocked branch because res is not in scope', () => {
    const req = { query: { url: 'https://example.com' }, headers: {} };
    expect(() => router(req)).toThrow(ReferenceError);
  });
});

describe('getContact', () => {
  test('prefers CONTACT over the other sources', () => {
    const env = {
      CONTACT: 'me@example.com',
      VERCEL_BRANCH_URL: 'branch.example.com',
      VERCEL_URL: 'prod.example.com'
    };
    expect(getContact(env)).toBe('me@example.com');
  });

  test('falls back to VERCEL_BRANCH_URL when CONTACT is missing', () => {
    const env = { VERCEL_BRANCH_URL: 'branch.example.com', VERCEL_URL: 'prod.example.com' };
    expect(getContact(env)).toBe('branch.example.com');
  });

  test('falls back to VERCEL_URL when CONTACT and branch url are missing', () => {
    const env = { VERCEL_URL: 'prod.example.com' };
    expect(getContact(env)).toBe('prod.example.com');
  });

  test('uses the fallback string when nothing is set', () => {
    expect(getContact({})).toBe(CONTACT_FALLBACK);
  });

  test('reads from process.env by default', () => {
    const previous = process.env.CONTACT;
    process.env.CONTACT = 'env-contact@example.com';
    try {
      expect(getContact()).toBe('env-contact@example.com');
    } finally {
      if (previous === undefined) {
        delete process.env.CONTACT;
      } else {
        process.env.CONTACT = previous;
      }
    }
  });
});

describe('setProxyHeaders', () => {
  function makeReq(overrides = {}) {
    return {
      headers: { 'x-forwarded-for': '203.0.113.7' },
      connection: { remoteAddress: '10.0.0.5' },
      socket: { localAddress: '10.0.0.1' },
      hostname: 'proxy.example.com',
      ...overrides
    };
  }

  test('forwards the client ip, hostname, proxy ip and contact headers', () => {
    const setHeader = jest.fn();
    const req = makeReq();
    const prev = process.env.CONTACT;
    process.env.CONTACT = 'me@example.com';
    try {
      setProxyHeaders({ setHeader }, req);
    } finally {
      if (prev === undefined) {
        delete process.env.CONTACT;
      } else {
        process.env.CONTACT = prev;
      }
    }

    expect(setHeader).toHaveBeenCalledWith('X-Forwarded-For', '203.0.113.7');
    expect(setHeader).toHaveBeenCalledWith('X-Proxy-Hostname', 'proxy.example.com');
    expect(setHeader).toHaveBeenCalledWith('X-Proxy-IP', '10.0.0.1');
    expect(setHeader).toHaveBeenCalledWith('X-Proxy-Contact', 'me@example.com');
  });

  test('falls back to the connection remote address when x-forwarded-for is absent', () => {
    const setHeader = jest.fn();
    const req = makeReq({ headers: {} });
    setProxyHeaders({ setHeader }, req);
    expect(setHeader).toHaveBeenCalledWith('X-Forwarded-For', '10.0.0.5');
  });
});

describe('handleProxyError', () => {
  test('logs the error and responds with a 500', () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = { writeHead: jest.fn(), end: jest.fn() };
    const err = new Error('boom');

    handleProxyError(err, {}, res);

    expect(errorSpy).toHaveBeenCalledWith('Proxy error:', err);
    expect(res.writeHead).toHaveBeenCalledWith(500, { 'Content-Type': 'text/plain' });
    expect(res.end).toHaveBeenCalledWith('Something went very wrong.');
    errorSpy.mockRestore();
  });
});

describe('logStartup', () => {
  let warnSpy;
  let logSpy;

  beforeEach(() => {
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
    logSpy.mockRestore();
  });

  test('warns when no contact method is configured', () => {
    logStartup(8080, {});
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(logSpy).toHaveBeenCalledTimes(1);
    expect(logSpy.mock.calls[0][0]).toContain('running on port 8080');
  });

  test('logs the configured contact and does not warn', () => {
    logStartup(3000, { CONTACT: 'me@example.com' });
    expect(warnSpy).not.toHaveBeenCalled();
    expect(logSpy).toHaveBeenCalledWith('Contact is set to: me@example.com');
    expect(logSpy.mock.calls[1][0]).toContain('running on port 3000');
  });
});

describe('start', () => {
  test('listens on the given port and runs the startup logger', (done) => {
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const server = start(0);
    server.on('listening', () => {
      expect(server.listening).toBe(true);
      server.close(() => {
        logSpy.mockRestore();
        warnSpy.mockRestore();
        done();
      });
    });
  });
});

describe('module exports', () => {
  test('exposes the express app and proxy middleware', () => {
    expect(typeof app).toBe('function');
    expect(typeof proxy).toBe('function');
  });

  test('exposes the expected constants', () => {
    expect(TARGET_URL).toBe('https://xivi.zeusteam.dev');
    expect(ipregex).toBeInstanceOf(RegExp);
  });
});
