# Security policy

Codlyio Studio is under active development. No release is currently designated as a supported security-maintenance branch.

## Reporting a vulnerability

Please use GitHub's **Report a vulnerability** private advisory flow for this repository when it becomes public. Until then, contact the repository owner privately through GitHub. Do not open a public issue containing an exploit, a token, a private workspace record, or a customer's data.

Include the affected commit or version, a minimal reproduction using a test account, impact, and suggested mitigation if known. Please avoid testing against accounts or services you do not own.

## Repository and deployment boundaries

- `.env.local` and other `.env.*` files are ignored; `.env.example` contains placeholders only.
- Provider and service keys belong in server-side secret storage. Supabase publishable keys are browser-facing; service-role keys are not.
- OAuth permissions and external writes require provider configuration and user approval. A proposed tool call should not be treated as proof that the provider executed it.
- A local deployment should use a new test Supabase project. The migrations in this repository are not a substitute for deployment-specific security review.

The public-readiness audit and remaining checks are documented in [PUBLIC_RELEASE_CHECKLIST.md](docs/PUBLIC_RELEASE_CHECKLIST.md).
