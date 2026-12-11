// The shape of a Despia access token: dcp_<43 base62>_<6 base62>.
export const TOKEN_RE = /^dcp_[0-9A-Za-z]{43}_[0-9A-Za-z]{6}$/;
