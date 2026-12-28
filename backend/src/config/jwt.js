import 'dotenv/config'

// This value was public in the repository, so a token signed with it proves nothing
const OLD_PUBLIC_DEFAULT = 'dev-secret-change-in-production'

const secret = process.env.JWT_SECRET?.trim()

if (!secret || secret === OLD_PUBLIC_DEFAULT) {
  throw new Error(
    'JWT_SECRET is missing or still the old public default. Set it to a long random value, ' +
    'for example the output of: openssl rand -hex 32'
  )
}

export const JWT_SECRET = process.env.JWT_SECRET
