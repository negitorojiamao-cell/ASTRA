# Windows distribution / Windows配布

## Portable runtime

The official Windows ZIP includes:

- `ASTRA Launcher.exe`
- the ASTRA CLI, source modules, examples and documentation
- `runtime/node.exe`, built from the Node.js 22 x64 release line by `actions/setup-node`
- `runtime/NODE_VERSION.txt`
- the Node.js license and notice files found beside the installed runtime

The GUI, `ASTRA.cmd` and `astra.ps1` prefer this bundled executable. They fall back to a system `node.exe` only when the bundled runtime is absent, as in a source checkout. The Windows packaging workflow temporarily removes Node.js from `PATH` while exercising the packaged GUI and both CLI launchers. This proves that the package uses its bundled copy rather than accidentally relying on the runner's global installation.

The npm package and source checkout do not include the Windows runtime binary. Developers working from source need Node.js 18 or later.

## Optional Authenticode signing

The Windows workflow signs `ASTRA Launcher.exe` before creating the downloadable ZIP when both repository Actions secrets are configured:

1. `WINDOWS_SIGNING_PFX_BASE64`: the base64-encoded PFX code-signing certificate, private key included.
2. `WINDOWS_SIGNING_PFX_PASSWORD`: the PFX password.

Create these under **Repository Settings → Secrets and variables → Actions**. Never commit the PFX, password, or decoded certificate to the repository. Use a certificate whose Extended Key Usage permits code signing and whose identity is appropriate for the project owner.

The workflow uses SHA-256 file digests and an RFC 3161 timestamp. It verifies the resulting Authenticode signature before packaging. If the certificate secrets are absent, the build succeeds with an unsigned executable and emits a warning. Do not describe such a build as signed or trusted by Windows.

Pull requests from forks do not receive repository secrets, so their launcher artifacts are expected to be unsigned. A tagged release should be created only after the owner has reviewed the changes and configured the certificate, when signing is desired.

## Release integrity

Every Windows package build creates:

- `ASTRA-Windows-x64.zip`
- `ASTRA-Windows-x64.zip.sha256`

Pushing a `v*` tag publishes both files to the corresponding GitHub Release. The checksum detects accidental archive corruption; it is not a digital signature and does not authenticate the publisher. Authenticode signing of the executable and the archive checksum serve different purposes.

## Owner decisions still required

The repository is marked `UNLICENSED`. This distribution document does not grant a license to ASTRA or its bundled dependencies. The project owner must choose and add an explicit license before inviting third-party reuse or contributions.
