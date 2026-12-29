// The CRM issues opaque, unpadded base64url tokens from 32 random bytes.
export function bearerToken(authorization?: string) {
  return /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization ?? '')?.[1]
}
