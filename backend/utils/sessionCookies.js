const config = require('../config');

function options(req, name) {
    const production = config.nodeEnv === 'production';
    return {
        httpOnly: name !== 'csrfToken',
        secure: production || Boolean(req.socket.encrypted),
        sameSite: production ? 'none' : 'lax',
        // The hosted frontend and API are on separate sites. Keep the API
        // cookies scoped to the top-level site even in Chrome Incognito.
        partitioned: production,
    };
}

function setSessionCookie(req, res, name, value, maxAge) {
    const settings = options(req, name);
    // Retire legacy cookies so an older token cannot shadow the new one.
    if (settings.partitioned && req.cookies?.[name]) {
        res.clearCookie(name, { ...settings, partitioned: false });
    }
    res.cookie(name, value, { ...settings, maxAge });
}

function clearSessionCookies(req, res) {
    for (const name of ['token', 'refreshToken', 'csrfToken']) {
        const settings = options(req, name);
        if (settings.partitioned) {
            res.clearCookie(name, { ...settings, partitioned: false });
        }
        res.clearCookie(name, settings);
    }
}

module.exports = { setSessionCookie, clearSessionCookies };
