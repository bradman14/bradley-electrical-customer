type AuthResult = { error: { message: string } | null }

export async function authRequestError(
  request: () => Promise<AuthResult>,
  fallback: string,
): Promise<string | null> {
  try {
    const result = await request()
    return result.error?.message ?? null
  } catch {
    return fallback
  }
}
