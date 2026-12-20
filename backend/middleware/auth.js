const { jwtVerify } = require("jose");
const config = require("../config");
const { hashToken } = require("../utils/validation");

async function auth(req, res, next) {
  let token = req.cookies ? req.cookies.token : null;

  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7);
    }
  }

  if (!token) {
    return res.status(401).json({ error: "No token provided" });
  }

  try {
    const secret = new TextEncoder().encode(config.jwtSecret);
    const { payload } = await jwtVerify(token, secret);
    req.user = { id: payload.userId, role: payload.role };

    // Real-time session revocation check
    const refreshTokenCookie = req.cookies ? req.cookies.refreshToken : null;
    if (refreshTokenCookie && req.prisma) {
      const session = await req.prisma.refreshToken.findUnique({
        where: { token: hashToken(refreshTokenCookie) },
        select: { revoked: true, userId: true, expiresAt: true }
      });
      req.hasActiveSession = Boolean(session && !session.revoked &&
        session.userId === req.user.id && session.expiresAt > new Date());
      if (session?.revoked) {
        const isProd = config.nodeEnv === 'production';
        res.clearCookie("token", { httpOnly: true, secure: isProd || Boolean(req.socket.encrypted), sameSite: isProd ? "None" : "Lax" });
        res.clearCookie("refreshToken", { httpOnly: true, secure: isProd || Boolean(req.socket.encrypted), sameSite: isProd ? "None" : "Lax" });
        res.clearCookie("csrfToken", { httpOnly: false, secure: isProd || Boolean(req.socket.encrypted), sameSite: isProd ? "None" : "Lax" });
        return res.status(401).json({ error: "Session revoked" });
      }
    }

    next();
  } catch (err) {
    if (err.code === "ERR_JWT_EXPIRED") {
      return res.status(401).json({ error: "Token expired" });
    }
    return res.status(401).json({ error: "Invalid token" });
  }
}

const protect = auth;

// Like `protect`, but never rejects the request — populates req.user when a
// valid token is present (cookie or Bearer), otherwise just proceeds
// anonymously. For routes that should behave better for logged-in users
// without requiring login (e.g. Zen's personalized answers).
async function optionalAuth(req, res, next) {
  let token = req.cookies ? req.cookies.token : null;

  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7);
    }
  }

  if (!token) {
    return next();
  }

  try {
    const secret = new TextEncoder().encode(config.jwtSecret);
    const { payload } = await jwtVerify(token, secret);
    req.user = { id: payload.userId, role: payload.role };
  } catch {
    // Missing/invalid/expired token — proceed anonymously rather than block.
  }
  next();
}

async function requireProfileComplete(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }

  try {
    const user = await req.prisma.user.findUnique({
      where: { id: req.user.id },
      select: { isProfileComplete: true }
    });

    if (!user || !user.isProfileComplete) {
      return res.status(403).json({ error: "Please complete your profile first" });
    }

    next();
  } catch (err) {
    next(err);
  }
}

const authorize = (...roles) => {
  // Role comes straight from the verified JWT (set at login/refresh), which is
  // exactly what the old DB lookup returned — saving one round-trip on every
  // protected request. Role changes take effect on the next login/refresh.
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
};

module.exports = { protect, optionalAuth, authorize, requireProfileComplete };
