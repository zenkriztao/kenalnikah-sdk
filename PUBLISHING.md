# Publishing

Steps for the owner or release coordinator. Nothing here runs automatically. Follow the order:
npm packages first (sdk, cli, mcp), then the MCP Registry, because the registry checks the published
`kenalnikah-mcp` package for `mcpName`.

Sources used for the registry steps (checked 5 December 2026, registry release v1.8.21):

- https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/quickstart.mdx
- https://github.com/modelcontextprotocol/registry/blob/main/docs/modelcontextprotocol-io/authentication.mdx
- https://github.com/modelcontextprotocol/registry/blob/main/docs/reference/cli/commands.md
- https://github.com/modelcontextprotocol/registry/blob/main/docs/reference/server-json/official-registry-requirements.md

## 0. Before you start

1. The public API and `https://kenalnikah.id/mcp` must be live. The registry resolves the `remotes`
   host when you publish, and users will connect right away.

   ```sh
   curl -sS https://kenalnikah.id/api/v1/ | head -c 300; echo
   curl -sS https://kenalnikah.id/mcp \
     -H 'Content-Type: application/json' \
     -H 'Accept: application/json, text/event-stream' \
     -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"check","version":"0"}}}'
   ```

   The second command must return `serverInfo.name` `id.kenalnikah/kenalnikah`.

2. Run the tests and check the tarball contents from the `agent-kit` root:

   ```sh
   npm test
   npm run pack:check
   ```

   Each package should ship only `package.json`, `README.md`, `LICENSE` and its `src` / `bin`
   files (plus `index.d.ts` for the SDK). No tests.

3. Confirm the names are still free (a 404 is the expected answer):

   ```sh
   npm view kenalnikah-sdk name
   npm view kenalnikah-cli name
   npm view kenalnikah-mcp name
   ```

## 1. Publish to npm

Use the npm account that will own the packages, with two-factor authentication on.

```sh
npm login
npm whoami

cd packages/sdk && npm publish --access public && cd ../..
cd packages/cli && npm publish --access public && cd ../..
cd packages/mcp && npm publish --access public && cd ../..
```

With 2FA for writes, npm asks for a one-time code, or pass `--otp 123456`. The packages are unscoped,
so `--access public` is the default anyway; it is kept to make the intent explicit.

Verify:

```sh
npm view kenalnikah-sdk version
npm view kenalnikah-cli bin
npm view kenalnikah-mcp mcpName          # must print id.kenalnikah/kenalnikah
npx -y kenalnikah-cli@0.1.0 --version
npx -y kenalnikah-cli@0.1.0 tracks
npx -y kenalnikah-mcp@0.1.0 --version
```

## 2. Install mcp-publisher

Pick one (from the registry quickstart):

```sh
# macOS / Linux
curl -L "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_$(uname -s | tr '[:upper:]' '[:lower:]')_$(uname -m | sed 's/x86_64/amd64/;s/aarch64/arm64/').tar.gz" | tar xz mcp-publisher && sudo mv mcp-publisher /usr/local/bin/

# Homebrew
brew install mcp-publisher
```

```powershell
# Windows PowerShell
$arch = if ([System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -eq "Arm64") { "arm64" } else { "amd64" }; Invoke-WebRequest -Uri "https://github.com/modelcontextprotocol/registry/releases/latest/download/mcp-publisher_windows_$arch.tar.gz" -OutFile "mcp-publisher.tar.gz"; tar xf mcp-publisher.tar.gz mcp-publisher.exe; rm mcp-publisher.tar.gz
```

Note: on a Windows laptop with Smart App Control on, the unsigned `mcp-publisher.exe` is blocked.
Use macOS, Linux, WSL or a server instead.

```sh
mcp-publisher --help
```

## 3. Check the HTTP domain proof

The namespace `id.kenalnikah/*` is proven with HTTP authentication for `kenalnikah.id`. The public key
is already served at `https://kenalnikah.id/.well-known/mcp-registry-auth`. Request it the way the
registry does:

```sh
curl -sS -o - -w '\n%{http_code}\n' \
  -H 'Accept: text/plain' \
  -A 'mcp-registry/1.0' \
  https://kenalnikah.id/.well-known/mcp-registry-auth
```

Expected: status `200` and the body

```text
v=MCPv1; k=ed25519; p=lN3EgQmaSd1NY3ZuECJmRSb8WrfdDdqotG0QslfD/3c=
```

The registry fetches this file from Google Cloud with no redirects allowed, a 15 second budget and a
4096 byte limit. A WAF or bot rule (for example Cloudflare bot fight mode or a challenge page), a
redirect, or an HTML error page makes login fail with `token exchange failed with status 401`.

## 4. Log in with the private key

The private key is the Ed25519 key that matches the public key above. Keep it out of the repository
(`*.pem`, `*.hex` and `mcp-key.*` are ignored by `.gitignore`). `mcp-publisher` wants the 32 byte seed
as 64 hex characters. From a PEM file:

```sh
openssl pkey -in key.pem -noout -text | sed -n '/priv:/,/pub:/p' | sed '1d;$d' | tr -d ' :\n'
```

Then log in with one of these forms. The environment variable keeps the key out of the process list
and shell history:

```sh
# recommended
MCP_PRIVATE_KEY="<64 hex characters>" mcp-publisher login http --domain kenalnikah.id

# or from a file that holds the hex key (not the PEM)
mcp-publisher login http --domain kenalnikah.id --private-key-file ./key.hex

# or inline (visible in shell history)
mcp-publisher login http --domain kenalnikah.id --private-key <64 hex characters>
```

`--algorithm` defaults to `ed25519`, which matches the published key.

## 5. Publish to the MCP Registry

Run from the `agent-kit` root, where `server.json` lives:

```sh
mcp-publisher validate server.json
mcp-publisher publish server.json
mcp-publisher logout
```

`server.json` uses the schema
`https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json`, the current version in
the registry source (`pkg/model/constants.go`). If `validate` reports a newer schema, update `$schema`
and re-run.

Verify:

```sh
curl -sS "https://registry.modelcontextprotocol.io/v0.1/servers?search=id.kenalnikah/kenalnikah"
```

The answer should list `id.kenalnikah/kenalnikah` version `0.1.0` with the `streamable-http` remote and
the `kenalnikah-mcp` npm package.

## Releasing a new version

1. Bump `version` in the package's `package.json` and the matching `VERSION` constant
   (`packages/sdk/src/client.js`, `packages/cli/src/api.js`, `packages/mcp/src/proxy.js`). The tests
   fail if they differ.
2. For an MCP release, also bump `version` and `packages[0].version` in `server.json`. Registry
   versions are immutable, so every publish needs a new version.
3. `npm test`, `npm run pack:check`, publish to npm, then `mcp-publisher publish server.json`.
