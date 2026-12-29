# JobPilot dependencies

The server dependencies are pinned in [package-lock.json](package-lock.json). Resume import uses PDF.js, yauzl and saxes. The local PDF verifier uses pdf-lib when installed. Playwright Core is used for the browser integration test. No browser binary is bundled by Playwright Core.

The frontend uses [bun.lock](jobpilot-career-desk/bun.lock). The frozen install with lifecycle scripts disabled completed successfully, including Oxlint. See [the build instructions](README.md#build-and-test).

## Historical offline inventory

The following notes describe the earlier offline build before registry access was available.

This offline inventory uses the copied jobpilot-career-desk/bun.lock and package.json. The intended source is the [public npm registry](https://registry.npmjs.org/). All lock records use the default registry slot. The registry was unreachable from the local shell. The frozen Bun install did not complete. The build uses 517 Windows-compatible lock entries copied into the nested node_modules from the existing extracted Bun cache. I checked the installed package names and versions against the lock, including nested versions. Extracted cache entries do not permit rechecking the original tarball integrity hashes. No lifecycle scripts were run. The lock is unchanged.

## Missing from the Windows x64 cache

The following 12 entries were unavailable. This build, its local TypeScript check and Vitest run succeeded without them. Oxlint and the inactive scaffold tooling are incomplete. Other platform binaries are outside this list.

| Package | Locked version | Registry metadata |
| --- | --- | --- |
| `@babel/helper-string-parser` | 7.29.17 | [npm](https://registry.npmjs.org/@babel%2fhelper-string-parser/7.29.17) |
| `@babel/helper-validator-identifier` | 7.29.17 | [npm](https://registry.npmjs.org/@babel%2fhelper-validator-identifier/7.29.17) |
| `@babel/types` | 7.29.18 | [npm](https://registry.npmjs.org/@babel%2ftypes/7.29.18) |
| `@lovable.dev/vite-tanstack-config` | 2.31.0 | [npm](https://registry.npmjs.org/@lovable.dev%2fvite-tanstack-config/2.31.0) |
| `@oxlint-tsgolint/win32-x64` | 7.0.2009 | [npm](https://registry.npmjs.org/@oxlint-tsgolint%2fwin32-x64/7.0.2009) |
| `@oxlint/binding-win32-x64-msvc` | 1.94.0 | [npm](https://registry.npmjs.org/@oxlint%2fbinding-win32-x64-msvc/1.94.0) |
| `oxlint` | 1.94.0 | [npm](https://registry.npmjs.org/oxlint/1.94.0) |
| `oxlint-tsgolint` | 7.0.2009 | [npm](https://registry.npmjs.org/oxlint-tsgolint/7.0.2009) |
| `@emnapi/core` | 1.11.3 | [npm](https://registry.npmjs.org/@emnapi%2fcore/1.11.3) |
| `@emnapi/runtime` | 1.11.3 | [npm](https://registry.npmjs.org/@emnapi%2fruntime/1.11.3) |
| `@emnapi/wasi-threads` | 1.2.3 | [npm](https://registry.npmjs.org/@emnapi%2fwasi-threads/1.2.3) |
| `@napi-rs/wasm-runtime` | 1.2.7 | [npm](https://registry.npmjs.org/@napi-rs%2fwasm-runtime/1.2.7) |

For a complete dependency install on a machine with registry access, run `bun install --frozen-lockfile --ignore-scripts --registry https://registry.npmjs.org` inside the nested frontend. Keep the existing lockfile. The active route tree is assembled in `src/workspace-routes.ts`. It does not need the scaffold's Babel-based route generator.

## Local tools and backend

Node.js 26.14.0 and Bun 1.4.5 were already present. Use Node 22.18 or later for the integration tests that load TypeScript directly. The Node server has no mandatory package install. This machine has Poppler pdfinfo 26.11.0. It successfully counted synthetic PDFs. The optional npm parser [pdf-lib 1.17.1](https://registry.npmjs.org/pdf-lib/1.17.1) is an alternative and was absent. Its transitive dependencies are outside the frontend lock. The built-in LaTeX subset supports local text layout or browser printing with Chrome, Edge or Chromium. A working page-count parser is required for either layout. No native TeX distribution or browser extension is required.

## Frontend package list

The copied manifest declares 52 dependencies and 23 development dependencies. The existing lock fixes the versions below. The full install includes unused scaffold libraries. The client entry uses TanStack Router and Vite directly. The Lovable wrapper, Nitro and Start server are inactive.

### Dependencies

| Package | Locked version | Registry metadata |
| --- | --- | --- |
| @hookform/resolvers | 5.5.7 | [npm](https://registry.npmjs.org/@hookform%2Fresolvers/5.5.7) |
| @radix-ui/react-accordion | 1.2.20 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-accordion/1.2.20) |
| @radix-ui/react-alert-dialog | 1.1.23 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-alert-dialog/1.1.23) |
| @radix-ui/react-aspect-ratio | 1.1.15 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-aspect-ratio/1.1.15) |
| @radix-ui/react-avatar | 1.2.6 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-avatar/1.2.6) |
| @radix-ui/react-checkbox | 1.3.11 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-checkbox/1.3.11) |
| @radix-ui/react-collapsible | 1.1.20 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-collapsible/1.1.20) |
| @radix-ui/react-context-menu | 2.3.7 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-context-menu/2.3.7) |
| @radix-ui/react-dialog | 1.1.23 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-dialog/1.1.23) |
| @radix-ui/react-dropdown-menu | 2.1.24 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-dropdown-menu/2.1.24) |
| @radix-ui/react-hover-card | 1.1.23 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-hover-card/1.1.23) |
| @radix-ui/react-label | 2.1.15 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-label/2.1.15) |
| @radix-ui/react-menubar | 1.1.24 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-menubar/1.1.24) |
| @radix-ui/react-navigation-menu | 1.2.22 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-navigation-menu/1.2.22) |
| @radix-ui/react-popover | 1.1.23 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-popover/1.1.23) |
| @radix-ui/react-progress | 1.1.16 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-progress/1.1.16) |
| @radix-ui/react-radio-group | 1.4.7 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-radio-group/1.4.7) |
| @radix-ui/react-scroll-area | 1.2.18 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-scroll-area/1.2.18) |
| @radix-ui/react-select | 2.3.7 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-select/2.3.7) |
| @radix-ui/react-separator | 1.1.15 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-separator/1.1.15) |
| @radix-ui/react-slider | 1.4.7 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-slider/1.4.7) |
| @radix-ui/react-slot | 1.3.3 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-slot/1.3.3) |
| @radix-ui/react-switch | 1.3.7 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-switch/1.3.7) |
| @radix-ui/react-tabs | 1.1.21 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-tabs/1.1.21) |
| @radix-ui/react-toggle | 1.1.18 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-toggle/1.1.18) |
| @radix-ui/react-toggle-group | 1.1.19 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-toggle-group/1.1.19) |
| @radix-ui/react-tooltip | 1.2.16 | [npm](https://registry.npmjs.org/@radix-ui%2Freact-tooltip/1.2.16) |
| @tailwindcss/vite | 4.3.5 | [npm](https://registry.npmjs.org/@tailwindcss%2Fvite/4.3.5) |
| @tanstack/react-query | 5.101.4 | [npm](https://registry.npmjs.org/@tanstack%2Freact-query/5.101.4) |
| @tanstack/react-router | 1.170.42 | [npm](https://registry.npmjs.org/@tanstack%2Freact-router/1.170.42) |
| @tanstack/react-start | 1.168.61 | [npm](https://registry.npmjs.org/@tanstack%2Freact-start/1.168.61) |
| @tanstack/router-plugin | 1.168.43 | [npm](https://registry.npmjs.org/@tanstack%2Frouter-plugin/1.168.43) |
| class-variance-authority | 0.7.1 | [npm](https://registry.npmjs.org/class-variance-authority/0.7.1) |
| clsx | 2.1.1 | [npm](https://registry.npmjs.org/clsx/2.1.1) |
| cmdk | 1.1.1 | [npm](https://registry.npmjs.org/cmdk/1.1.1) |
| date-fns | 4.4.0 | [npm](https://registry.npmjs.org/date-fns/4.4.0) |
| embla-carousel-react | 8.6.0 | [npm](https://registry.npmjs.org/embla-carousel-react/8.6.0) |
| input-otp | 1.4.2 | [npm](https://registry.npmjs.org/input-otp/1.4.2) |
| lucide-react | 0.575.0 | [npm](https://registry.npmjs.org/lucide-react/0.575.0) |
| react | 19.2.8 | [npm](https://registry.npmjs.org/react/19.2.8) |
| react-day-picker | 9.14.0 | [npm](https://registry.npmjs.org/react-day-picker/9.14.0) |
| react-dom | 19.2.8 | [npm](https://registry.npmjs.org/react-dom/19.2.8) |
| react-hook-form | 7.83.0 | [npm](https://registry.npmjs.org/react-hook-form/7.83.0) |
| react-resizable-panels | 4.12.2 | [npm](https://registry.npmjs.org/react-resizable-panels/4.12.2) |
| recharts | 2.15.4 | [npm](https://registry.npmjs.org/recharts/2.15.4) |
| sonner | 2.0.7 | [npm](https://registry.npmjs.org/sonner/2.0.7) |
| tailwind-merge | 3.6.0 | [npm](https://registry.npmjs.org/tailwind-merge/3.6.0) |
| tailwindcss | 4.3.5 | [npm](https://registry.npmjs.org/tailwindcss/4.3.5) |
| tw-animate-css | 1.4.0 | [npm](https://registry.npmjs.org/tw-animate-css/1.4.0) |
| vaul | 1.1.2 | [npm](https://registry.npmjs.org/vaul/1.1.2) |
| vite-tsconfig-paths | 6.1.1 | [npm](https://registry.npmjs.org/vite-tsconfig-paths/6.1.1) |
| zod | 4.6.7 | [npm](https://registry.npmjs.org/zod/4.6.7) |

### Development and tests

| Package | Locked version | Registry metadata |
| --- | --- | --- |
| @eslint/js | 9.39.5 | [npm](https://registry.npmjs.org/@eslint%2Fjs/9.39.5) |
| @lovable.dev/vite-tanstack-config | 2.31.0 | [npm](https://registry.npmjs.org/@lovable.dev%2Fvite-tanstack-config/2.31.0) |
| @testing-library/jest-dom | 6.10.0 | [npm](https://registry.npmjs.org/@testing-library%2Fjest-dom/6.10.0) |
| @testing-library/react | 16.3.3 | [npm](https://registry.npmjs.org/@testing-library%2Freact/16.3.3) |
| @types/node | 22.20.1 | [npm](https://registry.npmjs.org/@types%2Fnode/22.20.1) |
| @types/react | 19.2.17 | [npm](https://registry.npmjs.org/@types%2Freact/19.2.17) |
| @types/react-dom | 19.2.3 | [npm](https://registry.npmjs.org/@types%2Freact-dom/19.2.3) |
| @vitejs/plugin-react | 5.2.0 | [npm](https://registry.npmjs.org/@vitejs%2Fplugin-react/5.2.0) |
| eslint | 9.39.5 | [npm](https://registry.npmjs.org/eslint/9.39.5) |
| eslint-config-prettier | 10.1.8 | [npm](https://registry.npmjs.org/eslint-config-prettier/10.1.8) |
| eslint-plugin-prettier | 5.5.6 | [npm](https://registry.npmjs.org/eslint-plugin-prettier/5.5.6) |
| eslint-plugin-react-hooks | 5.2.0 | [npm](https://registry.npmjs.org/eslint-plugin-react-hooks/5.2.0) |
| eslint-plugin-react-refresh | 0.4.26 | [npm](https://registry.npmjs.org/eslint-plugin-react-refresh/0.4.26) |
| globals | 15.15.0 | [npm](https://registry.npmjs.org/globals/15.15.0) |
| jsdom | 20.0.3 | [npm](https://registry.npmjs.org/jsdom/20.0.3) |
| nitro | 3.0.260603-beta | [npm](https://registry.npmjs.org/nitro/3.0.260603-beta) |
| oxlint | 1.94.0 | [npm](https://registry.npmjs.org/oxlint/1.94.0) |
| oxlint-tsgolint | 7.0.2009 | [npm](https://registry.npmjs.org/oxlint-tsgolint/7.0.2009) |
| prettier | 3.9.6 | [npm](https://registry.npmjs.org/prettier/3.9.6) |
| typescript | 5.9.3 | [npm](https://registry.npmjs.org/typescript/5.9.3) |
| typescript-eslint | 8.73.0 | [npm](https://registry.npmjs.org/typescript-eslint/8.73.0) |
| vite | 8.1.7 | [npm](https://registry.npmjs.org/vite/8.1.7) |
| vitest | 4.1.12 | [npm](https://registry.npmjs.org/vitest/4.1.12) |

## Full lock inventory

All 605 lock records follow, including the direct packages, transitive packages and optional builds for different operating systems. Only applicable platform packages should be installed. See the original bun.lock in the nested copy for the integrity digests and dependency edges.

| Lock key | Exact package and version |
| --- | --- |
| @adobe/css-tools | @adobe/css-tools@4.5.0 |
| @babel/code-frame | @babel/code-frame@7.29.7 |
| @babel/compat-data | @babel/compat-data@7.29.7 |
| @babel/core | @babel/core@7.29.7 |
| @babel/generator | @babel/generator@7.29.7 |
| @babel/helper-compilation-targets | @babel/helper-compilation-targets@7.29.7 |
| @babel/helper-globals | @babel/helper-globals@7.29.7 |
| @babel/helper-module-imports | @babel/helper-module-imports@7.29.7 |
| @babel/helper-module-transforms | @babel/helper-module-transforms@7.29.7 |
| @babel/helper-plugin-utils | @babel/helper-plugin-utils@7.29.7 |
| @babel/helper-string-parser | @babel/helper-string-parser@7.29.17 |
| @babel/helper-validator-identifier | @babel/helper-validator-identifier@7.29.17 |
| @babel/helper-validator-option | @babel/helper-validator-option@7.29.7 |
| @babel/helpers | @babel/helpers@7.29.7 |
| @babel/parser | @babel/parser@7.29.7 |
| @babel/plugin-transform-react-jsx-self | @babel/plugin-transform-react-jsx-self@7.29.7 |
| @babel/plugin-transform-react-jsx-source | @babel/plugin-transform-react-jsx-source@7.29.7 |
| @babel/runtime | @babel/runtime@7.29.7 |
| @babel/template | @babel/template@7.29.7 |
| @babel/traverse | @babel/traverse@7.29.7 |
| @babel/types | @babel/types@7.29.18 |
| @date-fns/tz | @date-fns/tz@1.5.0 |
| @emnapi/core | @emnapi/core@2.0.0-alpha.3 |
| @emnapi/runtime | @emnapi/runtime@2.0.0-alpha.3 |
| @emnapi/wasi-threads | @emnapi/wasi-threads@2.0.1 |
| @eslint-community/eslint-utils | @eslint-community/eslint-utils@4.10.1 |
| @eslint-community/regexpp | @eslint-community/regexpp@4.12.2 |
| @eslint/config-array | @eslint/config-array@0.21.2 |
| @eslint/config-helpers | @eslint/config-helpers@0.4.2 |
| @eslint/core | @eslint/core@0.17.0 |
| @eslint/eslintrc | @eslint/eslintrc@3.3.6 |
| @eslint/js | @eslint/js@9.39.5 |
| @eslint/object-schema | @eslint/object-schema@2.1.7 |
| @eslint/plugin-kit | @eslint/plugin-kit@0.4.1 |
| @floating-ui/core | @floating-ui/core@1.8.0 |
| @floating-ui/dom | @floating-ui/dom@1.8.0 |
| @floating-ui/react-dom | @floating-ui/react-dom@2.1.9 |
| @floating-ui/utils | @floating-ui/utils@0.2.12 |
| @hookform/resolvers | @hookform/resolvers@5.5.7 |
| @humanfs/core | @humanfs/core@0.19.2 |
| @humanfs/node | @humanfs/node@0.16.8 |
| @humanfs/types | @humanfs/types@0.15.0 |
| @humanwhocodes/module-importer | @humanwhocodes/module-importer@1.0.1 |
| @humanwhocodes/retry | @humanwhocodes/retry@0.4.3 |
| @isaacs/nonrecursive-glob-match | @isaacs/nonrecursive-glob-match@1.1.0 |
| @jridgewell/gen-mapping | @jridgewell/gen-mapping@0.3.13 |
| @jridgewell/remapping | @jridgewell/remapping@2.3.5 |
| @jridgewell/resolve-uri | @jridgewell/resolve-uri@3.1.2 |
| @jridgewell/sourcemap-codec | @jridgewell/sourcemap-codec@1.5.5 |
| @jridgewell/trace-mapping | @jridgewell/trace-mapping@0.3.31 |
| @lovable.dev/vite-tanstack-config | @lovable.dev/vite-tanstack-config@2.31.0 |
| @napi-rs/wasm-runtime | @napi-rs/wasm-runtime@1.2.0 |
| @oozcitak/dom | @oozcitak/dom@2.0.2 |
| @oozcitak/infra | @oozcitak/infra@2.0.2 |
| @oozcitak/url | @oozcitak/url@3.0.0 |
| @oozcitak/util | @oozcitak/util@10.0.0 |
| @oxc-parser/binding-android-arm-eabi | @oxc-parser/binding-android-arm-eabi@0.120.0 |
| @oxc-parser/binding-android-arm64 | @oxc-parser/binding-android-arm64@0.120.0 |
| @oxc-parser/binding-darwin-arm64 | @oxc-parser/binding-darwin-arm64@0.120.0 |
| @oxc-parser/binding-darwin-x64 | @oxc-parser/binding-darwin-x64@0.120.0 |
| @oxc-parser/binding-freebsd-x64 | @oxc-parser/binding-freebsd-x64@0.120.0 |
| @oxc-parser/binding-linux-arm-gnueabihf | @oxc-parser/binding-linux-arm-gnueabihf@0.120.0 |
| @oxc-parser/binding-linux-arm-musleabihf | @oxc-parser/binding-linux-arm-musleabihf@0.120.0 |
| @oxc-parser/binding-linux-arm64-gnu | @oxc-parser/binding-linux-arm64-gnu@0.120.0 |
| @oxc-parser/binding-linux-arm64-musl | @oxc-parser/binding-linux-arm64-musl@0.120.0 |
| @oxc-parser/binding-linux-ppc64-gnu | @oxc-parser/binding-linux-ppc64-gnu@0.120.0 |
| @oxc-parser/binding-linux-riscv64-gnu | @oxc-parser/binding-linux-riscv64-gnu@0.120.0 |
| @oxc-parser/binding-linux-riscv64-musl | @oxc-parser/binding-linux-riscv64-musl@0.120.0 |
| @oxc-parser/binding-linux-s390x-gnu | @oxc-parser/binding-linux-s390x-gnu@0.120.0 |
| @oxc-parser/binding-linux-x64-gnu | @oxc-parser/binding-linux-x64-gnu@0.120.0 |
| @oxc-parser/binding-linux-x64-musl | @oxc-parser/binding-linux-x64-musl@0.120.0 |
| @oxc-parser/binding-openharmony-arm64 | @oxc-parser/binding-openharmony-arm64@0.120.0 |
| @oxc-parser/binding-wasm32-wasi | @oxc-parser/binding-wasm32-wasi@0.120.0 |
| @oxc-parser/binding-win32-arm64-msvc | @oxc-parser/binding-win32-arm64-msvc@0.120.0 |
| @oxc-parser/binding-win32-ia32-msvc | @oxc-parser/binding-win32-ia32-msvc@0.120.0 |
| @oxc-parser/binding-win32-x64-msvc | @oxc-parser/binding-win32-x64-msvc@0.120.0 |
| @oxc-project/types | @oxc-project/types@0.142.0 |
| @oxlint-tsgolint/darwin-arm64 | @oxlint-tsgolint/darwin-arm64@7.0.2009 |
| @oxlint-tsgolint/darwin-x64 | @oxlint-tsgolint/darwin-x64@7.0.2009 |
| @oxlint-tsgolint/linux-arm64 | @oxlint-tsgolint/linux-arm64@7.0.2009 |
| @oxlint-tsgolint/linux-x64 | @oxlint-tsgolint/linux-x64@7.0.2009 |
| @oxlint-tsgolint/win32-arm64 | @oxlint-tsgolint/win32-arm64@7.0.2009 |
| @oxlint-tsgolint/win32-x64 | @oxlint-tsgolint/win32-x64@7.0.2009 |
| @oxlint/binding-android-arm-eabi | @oxlint/binding-android-arm-eabi@1.94.0 |
| @oxlint/binding-android-arm64 | @oxlint/binding-android-arm64@1.94.0 |
| @oxlint/binding-darwin-arm64 | @oxlint/binding-darwin-arm64@1.94.0 |
| @oxlint/binding-darwin-x64 | @oxlint/binding-darwin-x64@1.94.0 |
| @oxlint/binding-freebsd-x64 | @oxlint/binding-freebsd-x64@1.94.0 |
| @oxlint/binding-linux-arm-gnueabihf | @oxlint/binding-linux-arm-gnueabihf@1.94.0 |
| @oxlint/binding-linux-arm-musleabihf | @oxlint/binding-linux-arm-musleabihf@1.94.0 |
| @oxlint/binding-linux-arm64-gnu | @oxlint/binding-linux-arm64-gnu@1.94.0 |
| @oxlint/binding-linux-arm64-musl | @oxlint/binding-linux-arm64-musl@1.94.0 |
| @oxlint/binding-linux-ppc64-gnu | @oxlint/binding-linux-ppc64-gnu@1.94.0 |
| @oxlint/binding-linux-riscv64-gnu | @oxlint/binding-linux-riscv64-gnu@1.94.0 |
| @oxlint/binding-linux-riscv64-musl | @oxlint/binding-linux-riscv64-musl@1.94.0 |
| @oxlint/binding-linux-s390x-gnu | @oxlint/binding-linux-s390x-gnu@1.94.0 |
| @oxlint/binding-linux-x64-gnu | @oxlint/binding-linux-x64-gnu@1.94.0 |
| @oxlint/binding-linux-x64-musl | @oxlint/binding-linux-x64-musl@1.94.0 |
| @oxlint/binding-openharmony-arm64 | @oxlint/binding-openharmony-arm64@1.94.0 |
| @oxlint/binding-win32-arm64-msvc | @oxlint/binding-win32-arm64-msvc@1.94.0 |
| @oxlint/binding-win32-ia32-msvc | @oxlint/binding-win32-ia32-msvc@1.94.0 |
| @oxlint/binding-win32-x64-msvc | @oxlint/binding-win32-x64-msvc@1.94.0 |
| @pkgr/core | @pkgr/core@0.3.6 |
| @radix-ui/number | @radix-ui/number@1.1.3 |
| @radix-ui/primitive | @radix-ui/primitive@1.1.7 |
| @radix-ui/react-accordion | @radix-ui/react-accordion@1.2.20 |
| @radix-ui/react-alert-dialog | @radix-ui/react-alert-dialog@1.1.23 |
| @radix-ui/react-arrow | @radix-ui/react-arrow@1.1.15 |
| @radix-ui/react-aspect-ratio | @radix-ui/react-aspect-ratio@1.1.15 |
| @radix-ui/react-avatar | @radix-ui/react-avatar@1.2.6 |
| @radix-ui/react-checkbox | @radix-ui/react-checkbox@1.3.11 |
| @radix-ui/react-collapsible | @radix-ui/react-collapsible@1.1.20 |
| @radix-ui/react-collection | @radix-ui/react-collection@1.1.15 |
| @radix-ui/react-compose-refs | @radix-ui/react-compose-refs@1.1.5 |
| @radix-ui/react-context | @radix-ui/react-context@1.2.2 |
| @radix-ui/react-context-menu | @radix-ui/react-context-menu@2.3.7 |
| @radix-ui/react-dialog | @radix-ui/react-dialog@1.1.23 |
| @radix-ui/react-direction | @radix-ui/react-direction@1.1.4 |
| @radix-ui/react-dismissable-layer | @radix-ui/react-dismissable-layer@1.1.19 |
| @radix-ui/react-dropdown-menu | @radix-ui/react-dropdown-menu@2.1.24 |
| @radix-ui/react-focus-guards | @radix-ui/react-focus-guards@1.1.6 |
| @radix-ui/react-focus-scope | @radix-ui/react-focus-scope@1.1.16 |
| @radix-ui/react-hover-card | @radix-ui/react-hover-card@1.1.23 |
| @radix-ui/react-id | @radix-ui/react-id@1.1.4 |
| @radix-ui/react-label | @radix-ui/react-label@2.1.15 |
| @radix-ui/react-menu | @radix-ui/react-menu@2.1.24 |
| @radix-ui/react-menubar | @radix-ui/react-menubar@1.1.24 |
| @radix-ui/react-navigation-menu | @radix-ui/react-navigation-menu@1.2.22 |
| @radix-ui/react-popover | @radix-ui/react-popover@1.1.23 |
| @radix-ui/react-popper | @radix-ui/react-popper@1.3.7 |
| @radix-ui/react-portal | @radix-ui/react-portal@1.1.17 |
| @radix-ui/react-presence | @radix-ui/react-presence@1.1.10 |
| @radix-ui/react-primitive | @radix-ui/react-primitive@2.1.10 |
| @radix-ui/react-progress | @radix-ui/react-progress@1.1.16 |
| @radix-ui/react-radio-group | @radix-ui/react-radio-group@1.4.7 |
| @radix-ui/react-roving-focus | @radix-ui/react-roving-focus@1.1.19 |
| @radix-ui/react-scroll-area | @radix-ui/react-scroll-area@1.2.18 |
| @radix-ui/react-select | @radix-ui/react-select@2.3.7 |
| @radix-ui/react-separator | @radix-ui/react-separator@1.1.15 |
| @radix-ui/react-slider | @radix-ui/react-slider@1.4.7 |
| @radix-ui/react-slot | @radix-ui/react-slot@1.3.3 |
| @radix-ui/react-switch | @radix-ui/react-switch@1.3.7 |
| @radix-ui/react-tabs | @radix-ui/react-tabs@1.1.21 |
| @radix-ui/react-toggle | @radix-ui/react-toggle@1.1.18 |
| @radix-ui/react-toggle-group | @radix-ui/react-toggle-group@1.1.19 |
| @radix-ui/react-tooltip | @radix-ui/react-tooltip@1.2.16 |
| @radix-ui/react-use-callback-ref | @radix-ui/react-use-callback-ref@1.1.4 |
| @radix-ui/react-use-controllable-state | @radix-ui/react-use-controllable-state@1.2.6 |
| @radix-ui/react-use-effect-event | @radix-ui/react-use-effect-event@0.0.5 |
| @radix-ui/react-use-is-hydrated | @radix-ui/react-use-is-hydrated@0.1.3 |
| @radix-ui/react-use-layout-effect | @radix-ui/react-use-layout-effect@1.1.4 |
| @radix-ui/react-use-previous | @radix-ui/react-use-previous@1.1.4 |
| @radix-ui/react-use-rect | @radix-ui/react-use-rect@1.1.4 |
| @radix-ui/react-use-size | @radix-ui/react-use-size@1.1.4 |
| @radix-ui/react-visually-hidden | @radix-ui/react-visually-hidden@1.2.11 |
| @radix-ui/rect | @radix-ui/rect@1.1.3 |
| @rolldown/binding-android-arm64 | @rolldown/binding-android-arm64@1.2.1 |
| @rolldown/binding-darwin-arm64 | @rolldown/binding-darwin-arm64@1.2.1 |
| @rolldown/binding-darwin-x64 | @rolldown/binding-darwin-x64@1.2.1 |
| @rolldown/binding-freebsd-x64 | @rolldown/binding-freebsd-x64@1.2.1 |
| @rolldown/binding-linux-arm-gnueabihf | @rolldown/binding-linux-arm-gnueabihf@1.2.1 |
| @rolldown/binding-linux-arm64-gnu | @rolldown/binding-linux-arm64-gnu@1.2.1 |
| @rolldown/binding-linux-arm64-musl | @rolldown/binding-linux-arm64-musl@1.2.1 |
| @rolldown/binding-linux-ppc64-gnu | @rolldown/binding-linux-ppc64-gnu@1.2.1 |
| @rolldown/binding-linux-s390x-gnu | @rolldown/binding-linux-s390x-gnu@1.2.1 |
| @rolldown/binding-linux-x64-gnu | @rolldown/binding-linux-x64-gnu@1.2.1 |
| @rolldown/binding-linux-x64-musl | @rolldown/binding-linux-x64-musl@1.2.1 |
| @rolldown/binding-openharmony-arm64 | @rolldown/binding-openharmony-arm64@1.2.1 |
| @rolldown/binding-wasm32-wasi | @rolldown/binding-wasm32-wasi@1.2.1 |
| @rolldown/binding-win32-arm64-msvc | @rolldown/binding-win32-arm64-msvc@1.2.1 |
| @rolldown/binding-win32-x64-msvc | @rolldown/binding-win32-x64-msvc@1.2.1 |
| @rolldown/pluginutils | @rolldown/pluginutils@1.0.0-rc.3 |
| @standard-schema/spec | @standard-schema/spec@1.1.0 |
| @standard-schema/utils | @standard-schema/utils@0.3.0 |
| @tabby_ai/hijri-converter | @tabby_ai/hijri-converter@1.0.5 |
| @tailwindcss/node | @tailwindcss/node@4.3.5 |
| @tailwindcss/oxide | @tailwindcss/oxide@4.3.5 |
| @tailwindcss/oxide-android-arm64 | @tailwindcss/oxide-android-arm64@4.3.5 |
| @tailwindcss/oxide-darwin-arm64 | @tailwindcss/oxide-darwin-arm64@4.3.5 |
| @tailwindcss/oxide-darwin-x64 | @tailwindcss/oxide-darwin-x64@4.3.5 |
| @tailwindcss/oxide-freebsd-x64 | @tailwindcss/oxide-freebsd-x64@4.3.5 |
| @tailwindcss/oxide-linux-arm-gnueabihf | @tailwindcss/oxide-linux-arm-gnueabihf@4.3.5 |
| @tailwindcss/oxide-linux-arm64-gnu | @tailwindcss/oxide-linux-arm64-gnu@4.3.5 |
| @tailwindcss/oxide-linux-arm64-musl | @tailwindcss/oxide-linux-arm64-musl@4.3.5 |
| @tailwindcss/oxide-linux-x64-gnu | @tailwindcss/oxide-linux-x64-gnu@4.3.5 |
| @tailwindcss/oxide-linux-x64-musl | @tailwindcss/oxide-linux-x64-musl@4.3.5 |
| @tailwindcss/oxide-wasm32-wasi | @tailwindcss/oxide-wasm32-wasi@4.3.5 |
| @tailwindcss/oxide-win32-arm64-msvc | @tailwindcss/oxide-win32-arm64-msvc@4.3.5 |
| @tailwindcss/oxide-win32-x64-msvc | @tailwindcss/oxide-win32-x64-msvc@4.3.5 |
| @tailwindcss/vite | @tailwindcss/vite@4.3.5 |
| @tanstack/devtools-bundler-core | @tanstack/devtools-bundler-core@0.1.1 |
| @tanstack/devtools-client | @tanstack/devtools-client@0.0.8 |
| @tanstack/devtools-event-bus | @tanstack/devtools-event-bus@0.4.2 |
| @tanstack/devtools-event-client | @tanstack/devtools-event-client@0.5.0 |
| @tanstack/devtools-vite | @tanstack/devtools-vite@0.8.3 |
| @tanstack/history | @tanstack/history@1.162.5 |
| @tanstack/query-core | @tanstack/query-core@5.101.4 |
| @tanstack/react-query | @tanstack/react-query@5.101.4 |
| @tanstack/react-router | @tanstack/react-router@1.170.42 |
| @tanstack/react-start | @tanstack/react-start@1.168.61 |
| @tanstack/react-start-client | @tanstack/react-start-client@1.168.40 |
| @tanstack/react-start-rsc | @tanstack/react-start-rsc@0.1.60 |
| @tanstack/react-start-server | @tanstack/react-start-server@1.167.47 |
| @tanstack/react-store | @tanstack/react-store@0.11.2 |
| @tanstack/router-core | @tanstack/router-core@1.171.35 |
| @tanstack/router-generator | @tanstack/router-generator@1.167.41 |
| @tanstack/router-plugin | @tanstack/router-plugin@1.168.43 |
| @tanstack/router-utils | @tanstack/router-utils@1.162.3 |
| @tanstack/start-client-core | @tanstack/start-client-core@1.170.35 |
| @tanstack/start-fn-stubs | @tanstack/start-fn-stubs@1.162.0 |
| @tanstack/start-plugin-core | @tanstack/start-plugin-core@1.171.50 |
| @tanstack/start-server-core | @tanstack/start-server-core@1.169.40 |
| @tanstack/start-storage-context | @tanstack/start-storage-context@1.167.37 |
| @tanstack/store | @tanstack/store@0.11.2 |
| @tanstack/virtual-file-routes | @tanstack/virtual-file-routes@1.162.0 |
| @testing-library/dom | @testing-library/dom@10.4.2 |
| @testing-library/jest-dom | @testing-library/jest-dom@6.10.0 |
| @testing-library/react | @testing-library/react@16.3.3 |
| @tootallnate/once | @tootallnate/once@2.0.1 |
| @tybys/wasm-util | @tybys/wasm-util@0.10.3 |
| @types/aria-query | @types/aria-query@5.0.4 |
| @types/babel__core | @types/babel__core@7.20.5 |
| @types/babel__generator | @types/babel__generator@7.27.0 |
| @types/babel__template | @types/babel__template@7.4.4 |
| @types/babel__traverse | @types/babel__traverse@7.28.0 |
| @types/chai | @types/chai@5.2.3 |
| @types/d3-array | @types/d3-array@3.2.2 |
| @types/d3-color | @types/d3-color@3.1.3 |
| @types/d3-ease | @types/d3-ease@3.0.2 |
| @types/d3-interpolate | @types/d3-interpolate@3.0.4 |
| @types/d3-path | @types/d3-path@3.1.1 |
| @types/d3-scale | @types/d3-scale@4.0.9 |
| @types/d3-shape | @types/d3-shape@3.1.8 |
| @types/d3-time | @types/d3-time@3.0.4 |
| @types/d3-timer | @types/d3-timer@3.0.2 |
| @types/deep-eql | @types/deep-eql@4.0.2 |
| @types/estree | @types/estree@1.0.9 |
| @types/json-schema | @types/json-schema@7.0.15 |
| @types/node | @types/node@22.20.1 |
| @types/react | @types/react@19.2.17 |
| @types/react-dom | @types/react-dom@19.2.3 |
| @typescript-eslint/eslint-plugin | @typescript-eslint/eslint-plugin@8.73.0 |
| @typescript-eslint/parser | @typescript-eslint/parser@8.73.0 |
| @typescript-eslint/project-service | @typescript-eslint/project-service@8.73.0 |
| @typescript-eslint/scope-manager | @typescript-eslint/scope-manager@8.73.0 |
| @typescript-eslint/tsconfig-utils | @typescript-eslint/tsconfig-utils@8.73.0 |
| @typescript-eslint/type-utils | @typescript-eslint/type-utils@8.73.0 |
| @typescript-eslint/types | @typescript-eslint/types@8.73.0 |
| @typescript-eslint/typescript-estree | @typescript-eslint/typescript-estree@8.73.0 |
| @typescript-eslint/utils | @typescript-eslint/utils@8.73.0 |
| @typescript-eslint/visitor-keys | @typescript-eslint/visitor-keys@8.73.0 |
| @vitejs/plugin-react | @vitejs/plugin-react@5.2.0 |
| @vitest/expect | @vitest/expect@4.1.12 |
| @vitest/mocker | @vitest/mocker@4.1.12 |
| @vitest/pretty-format | @vitest/pretty-format@4.1.12 |
| @vitest/runner | @vitest/runner@4.1.12 |
| @vitest/snapshot | @vitest/snapshot@4.1.12 |
| @vitest/spy | @vitest/spy@4.1.12 |
| @vitest/utils | @vitest/utils@4.1.12 |
| abab | abab@2.0.6 |
| acorn | acorn@8.18.0 |
| acorn-globals | acorn-globals@7.0.1 |
| acorn-jsx | acorn-jsx@5.3.2 |
| acorn-walk | acorn-walk@8.3.5 |
| agent-base | agent-base@6.0.2 |
| ajv | ajv@6.15.0 |
| ansi-regex | ansi-regex@5.0.1 |
| ansi-styles | ansi-styles@4.3.0 |
| ansis | ansis@4.3.1 |
| argparse | argparse@2.0.1 |
| aria-hidden | aria-hidden@1.2.6 |
| aria-query | aria-query@5.3.2 |
| assertion-error | assertion-error@2.0.1 |
| asynckit | asynckit@0.4.0 |
| babel-dead-code-elimination | babel-dead-code-elimination@1.0.12 |
| balanced-match | balanced-match@1.0.2 |
| baseline-browser-mapping | baseline-browser-mapping@2.11.4 |
| brace-expansion | brace-expansion@1.1.21 |
| browserslist | browserslist@4.28.7 |
| call-bind-apply-helpers | call-bind-apply-helpers@1.0.2 |
| callsites | callsites@3.1.0 |
| caniuse-lite | caniuse-lite@1.0.30001806 |
| chai | chai@6.2.2 |
| chalk | chalk@4.1.2 |
| chokidar | chokidar@5.0.0 |
| class-variance-authority | class-variance-authority@0.7.1 |
| clsx | clsx@2.1.1 |
| cmdk | cmdk@1.1.1 |
| color-convert | color-convert@2.0.1 |
| color-name | color-name@1.1.4 |
| combined-stream | combined-stream@1.0.8 |
| concat-map | concat-map@0.0.1 |
| consola | consola@3.4.2 |
| convert-source-map | convert-source-map@2.0.0 |
| cookie-es | cookie-es@3.1.1 |
| cross-spawn | cross-spawn@7.1.2 |
| crossws | crossws@0.4.10 |
| css.escape | css.escape@1.5.1 |
| cssom | cssom@0.5.0 |
| cssstyle | cssstyle@2.3.0 |
| csstype | csstype@3.2.3 |
| d3-array | d3-array@3.2.4 |
| d3-color | d3-color@3.1.0 |
| d3-ease | d3-ease@3.0.1 |
| d3-format | d3-format@3.1.2 |
| d3-interpolate | d3-interpolate@3.0.1 |
| d3-path | d3-path@3.1.0 |
| d3-scale | d3-scale@4.0.2 |
| d3-shape | d3-shape@3.2.0 |
| d3-time | d3-time@3.1.0 |
| d3-time-format | d3-time-format@4.1.0 |
| d3-timer | d3-timer@3.0.1 |
| data-urls | data-urls@3.0.2 |
| date-fns | date-fns@4.4.0 |
| date-fns-jalali | date-fns-jalali@4.1.0-0 |
| db0 | db0@0.3.4 |
| debug | debug@4.4.3 |
| decimal.js | decimal.js@10.6.0 |
| decimal.js-light | decimal.js-light@2.5.1 |
| deep-is | deep-is@0.1.4 |
| delayed-stream | delayed-stream@1.0.0 |
| dequal | dequal@2.0.3 |
| detect-libc | detect-libc@2.1.2 |
| detect-node-es | detect-node-es@1.1.0 |
| diff | diff@8.0.4 |
| dom-accessibility-api | dom-accessibility-api@0.6.3 |
| dom-helpers | dom-helpers@5.2.1 |
| domexception | domexception@4.0.0 |
| dunder-proto | dunder-proto@1.0.1 |
| electron-to-chromium | electron-to-chromium@1.5.398 |
| embla-carousel | embla-carousel@8.6.0 |
| embla-carousel-react | embla-carousel-react@8.6.0 |
| embla-carousel-reactive-utils | embla-carousel-reactive-utils@8.6.0 |
| enhanced-resolve | enhanced-resolve@5.27.0 |
| entities | entities@6.0.1 |
| env-runner | env-runner@0.1.16 |
| es-define-property | es-define-property@1.0.1 |
| es-errors | es-errors@1.3.0 |
| es-module-lexer | es-module-lexer@2.3.2 |
| es-object-atoms | es-object-atoms@1.1.2 |
| es-set-tostringtag | es-set-tostringtag@2.1.0 |
| escalade | escalade@3.2.0 |
| escape-string-regexp | escape-string-regexp@4.0.0 |
| escodegen | escodegen@2.1.0 |
| eslint | eslint@9.39.5 |
| eslint-config-prettier | eslint-config-prettier@10.1.8 |
| eslint-plugin-prettier | eslint-plugin-prettier@5.5.6 |
| eslint-plugin-react-hooks | eslint-plugin-react-hooks@5.2.0 |
| eslint-plugin-react-refresh | eslint-plugin-react-refresh@0.4.26 |
| eslint-scope | eslint-scope@8.4.0 |
| eslint-visitor-keys | eslint-visitor-keys@4.2.1 |
| espree | espree@10.4.0 |
| esprima | esprima@4.0.1 |
| esquery | esquery@1.7.0 |
| esrecurse | esrecurse@4.3.0 |
| estraverse | estraverse@5.3.0 |
| estree-walker | estree-walker@3.0.3 |
| esutils | esutils@2.0.3 |
| eventemitter3 | eventemitter3@4.0.7 |
| expect-type | expect-type@1.4.0 |
| exsolve | exsolve@1.1.1 |
| fast-deep-equal | fast-deep-equal@3.1.3 |
| fast-diff | fast-diff@1.3.0 |
| fast-equals | fast-equals@5.4.1 |
| fast-json-stable-stringify | fast-json-stable-stringify@2.1.0 |
| fast-levenshtein | fast-levenshtein@2.0.6 |
| fdir | fdir@6.5.0 |
| fetchdts | fetchdts@0.1.7 |
| file-entry-cache | file-entry-cache@8.0.0 |
| find-up | find-up@5.0.0 |
| flat-cache | flat-cache@4.0.1 |
| flatted | flatted@3.4.3 |
| form-data | form-data@4.0.6 |
| fsevents | fsevents@2.3.3 |
| function-bind | function-bind@1.1.2 |
| gensync | gensync@1.0.0-beta.2 |
| get-intrinsic | get-intrinsic@1.3.0 |
| get-nonce | get-nonce@1.0.1 |
| get-proto | get-proto@1.0.1 |
| glob-parent | glob-parent@6.0.2 |
| globals | globals@15.15.0 |
| globrex | globrex@0.1.2 |
| gopd | gopd@1.2.0 |
| graceful-fs | graceful-fs@4.2.11 |
| h3 | h3@2.0.1-rc.26 |
| h3-v2 | h3@2.0.1-rc.20 |
| has-flag | has-flag@4.0.0 |
| has-symbols | has-symbols@1.1.0 |
| has-tostringtag | has-tostringtag@1.0.2 |
| hasown | hasown@2.0.4 |
| hookable | hookable@6.1.1 |
| html-encoding-sniffer | html-encoding-sniffer@3.0.0 |
| http-proxy-agent | http-proxy-agent@5.0.0 |
| https-proxy-agent | https-proxy-agent@5.0.1 |
| httpxy | httpxy@0.5.5 |
| iconv-lite | iconv-lite@0.6.3 |
| ignore | ignore@5.3.2 |
| import-fresh | import-fresh@3.3.1 |
| imurmurhash | imurmurhash@0.1.4 |
| indent-string | indent-string@4.0.0 |
| input-otp | input-otp@1.4.2 |
| internmap | internmap@2.0.3 |
| is-extglob | is-extglob@2.1.1 |
| is-glob | is-glob@4.0.3 |
| is-potential-custom-element-name | is-potential-custom-element-name@1.0.1 |
| isbot | isbot@5.2.1 |
| isexe | isexe@2.0.0 |
| jiti | jiti@2.7.0 |
| js-tokens | js-tokens@4.0.0 |
| js-yaml | js-yaml@4.3.2 |
| jsdom | jsdom@20.0.3 |
| jsesc | jsesc@3.1.0 |
| json-buffer | json-buffer@3.0.1 |
| json-schema-traverse | json-schema-traverse@0.4.1 |
| json-stable-stringify-without-jsonify | json-stable-stringify-without-jsonify@1.0.1 |
| json5 | json5@2.2.3 |
| keyv | keyv@4.5.4 |
| launch-editor | launch-editor@2.14.2 |
| levn | levn@0.4.1 |
| lightningcss | lightningcss@1.33.0 |
| lightningcss-android-arm64 | lightningcss-android-arm64@1.33.0 |
| lightningcss-darwin-arm64 | lightningcss-darwin-arm64@1.33.0 |
| lightningcss-darwin-x64 | lightningcss-darwin-x64@1.33.0 |
| lightningcss-freebsd-x64 | lightningcss-freebsd-x64@1.33.0 |
| lightningcss-linux-arm-gnueabihf | lightningcss-linux-arm-gnueabihf@1.33.0 |
| lightningcss-linux-arm64-gnu | lightningcss-linux-arm64-gnu@1.33.0 |
| lightningcss-linux-arm64-musl | lightningcss-linux-arm64-musl@1.33.0 |
| lightningcss-linux-x64-gnu | lightningcss-linux-x64-gnu@1.33.0 |
| lightningcss-linux-x64-musl | lightningcss-linux-x64-musl@1.33.0 |
| lightningcss-win32-arm64-msvc | lightningcss-win32-arm64-msvc@1.33.0 |
| lightningcss-win32-x64-msvc | lightningcss-win32-x64-msvc@1.33.0 |
| locate-path | locate-path@6.0.0 |
| lodash | lodash@4.18.1 |
| lodash.merge | lodash.merge@4.6.2 |
| loose-envify | loose-envify@1.4.0 |
| lru-cache | lru-cache@5.1.1 |
| lucide-react | lucide-react@0.575.0 |
| lz-string | lz-string@1.5.0 |
| magic-string | magic-string@0.30.21 |
| math-intrinsics | math-intrinsics@1.1.0 |
| mime-db | mime-db@1.52.0 |
| mime-types | mime-types@2.1.35 |
| min-indent | min-indent@1.0.1 |
| minimatch | minimatch@3.1.5 |
| ms | ms@2.1.3 |
| nanoid | nanoid@3.3.18 |
| natural-compare | natural-compare@1.4.0 |
| nf3 | nf3@0.3.23 |
| nitro | nitro@3.0.260603-beta |
| node-releases | node-releases@2.0.51 |
| nwsapi | nwsapi@2.2.28 |
| object-assign | object-assign@4.1.1 |
| obug | obug@2.2.1 |
| ocache | ocache@0.1.5 |
| ofetch | ofetch@2.0.0-alpha.3 |
| ohash | ohash@2.0.11 |
| optionator | optionator@0.9.4 |
| oxc-parser | oxc-parser@0.120.0 |
| oxlint | oxlint@1.94.0 |
| oxlint-tsgolint | oxlint-tsgolint@7.0.2009 |
| p-limit | p-limit@3.1.0 |
| p-locate | p-locate@5.0.0 |
| parent-module | parent-module@1.0.1 |
| parse5 | parse5@7.3.0 |
| path-exists | path-exists@4.0.0 |
| path-key | path-key@3.1.1 |
| pathe | pathe@2.0.3 |
| picocolors | picocolors@1.1.1 |
| picomatch | picomatch@4.0.7 |
| postcss | postcss@8.5.24 |
| prelude-ls | prelude-ls@1.2.1 |
| prettier | prettier@3.9.6 |
| prettier-linter-helpers | prettier-linter-helpers@1.0.1 |
| pretty-format | pretty-format@27.5.1 |
| prop-types | prop-types@15.8.1 |
| psl | psl@1.15.0 |
| punycode | punycode@2.3.1 |
| querystringify | querystringify@2.2.0 |
| react | react@19.2.8 |
| react-day-picker | react-day-picker@9.14.0 |
| react-dom | react-dom@19.2.8 |
| react-hook-form | react-hook-form@7.83.0 |
| react-is | react-is@18.3.1 |
| react-refresh | react-refresh@0.18.0 |
| react-remove-scroll | react-remove-scroll@2.7.2 |
| react-remove-scroll-bar | react-remove-scroll-bar@2.3.8 |
| react-resizable-panels | react-resizable-panels@4.12.2 |
| react-smooth | react-smooth@4.0.4 |
| react-style-singleton | react-style-singleton@2.2.3 |
| react-transition-group | react-transition-group@4.4.5 |
| readdirp | readdirp@5.0.0 |
| recharts | recharts@2.15.4 |
| recharts-scale | recharts-scale@0.4.5 |
| redent | redent@3.0.0 |
| requires-port | requires-port@1.0.0 |
| resolve-from | resolve-from@4.0.0 |
| rolldown | rolldown@1.2.1 |
| rou3 | rou3@0.9.1 |
| safer-buffer | safer-buffer@2.1.2 |
| saxes | saxes@6.0.0 |
| scheduler | scheduler@0.27.0 |
| semver | semver@6.3.1 |
| seroval | seroval@1.6.11 |
| seroval-plugins | seroval-plugins@1.6.8 |
| shebang-command | shebang-command@2.0.0 |
| shebang-regex | shebang-regex@3.0.0 |
| shell-quote | shell-quote@1.12.0 |
| siginfo | siginfo@2.0.0 |
| sonner | sonner@2.0.7 |
| source-map | source-map@0.6.1 |
| source-map-js | source-map-js@1.2.2 |
| srvx | srvx@0.11.22 |
| stackback | stackback@0.0.2 |
| std-env | std-env@4.3.0 |
| strip-indent | strip-indent@3.0.0 |
| strip-json-comments | strip-json-comments@3.1.1 |
| supports-color | supports-color@7.2.0 |
| symbol-tree | symbol-tree@3.2.4 |
| synckit | synckit@0.11.13 |
| tailwind-merge | tailwind-merge@3.6.0 |
| tailwindcss | tailwindcss@4.3.5 |
| tapable | tapable@2.3.3 |
| tiny-invariant | tiny-invariant@1.3.3 |
| tinybench | tinybench@2.9.0 |
| tinyexec | tinyexec@1.3.1 |
| tinyglobby | tinyglobby@0.2.17 |
| tinyrainbow | tinyrainbow@3.2.0 |
| tough-cookie | tough-cookie@4.1.4 |
| tr46 | tr46@3.0.0 |
| ts-api-utils | ts-api-utils@2.5.0 |
| tsconfck | tsconfck@3.1.6 |
| tslib | tslib@2.8.1 |
| tw-animate-css | tw-animate-css@1.4.0 |
| type-check | type-check@0.4.0 |
| typescript | typescript@5.9.3 |
| typescript-eslint | typescript-eslint@8.73.0 |
| ufo | ufo@1.6.4 |
| undici-types | undici-types@6.21.0 |
| unenv | unenv@2.0.0-rc.24 |
| universalify | universalify@0.2.0 |
| unplugin | unplugin@3.7.0 |
| unstorage | unstorage@2.0.0-alpha.7 |
| update-browserslist-db | update-browserslist-db@1.2.3 |
| uri-js | uri-js@4.4.1 |
| url-parse | url-parse@1.5.10 |
| use-callback-ref | use-callback-ref@1.3.3 |
| use-sidecar | use-sidecar@1.1.3 |
| use-sync-external-store | use-sync-external-store@1.6.0 |
| vaul | vaul@1.1.2 |
| victory-vendor | victory-vendor@36.9.2 |
| vite | vite@8.1.7 |
| vite-tsconfig-paths | vite-tsconfig-paths@6.1.1 |
| vitefu | vitefu@1.1.3 |
| vitest | vitest@4.1.12 |
| w3c-xmlserializer | w3c-xmlserializer@4.0.0 |
| webidl-conversions | webidl-conversions@7.0.0 |
| webpack-virtual-modules | webpack-virtual-modules@0.6.2 |
| whatwg-encoding | whatwg-encoding@2.0.0 |
| whatwg-mimetype | whatwg-mimetype@3.0.0 |
| whatwg-url | whatwg-url@11.0.0 |
| which | which@2.0.2 |
| why-is-node-running | why-is-node-running@2.3.0 |
| word-wrap | word-wrap@1.2.5 |
| ws | ws@8.21.1 |
| xml-name-validator | xml-name-validator@4.0.0 |
| xmlbuilder2 | xmlbuilder2@4.0.3 |
| xmlchars | xmlchars@2.2.0 |
| yallist | yallist@3.1.1 |
| yocto-queue | yocto-queue@0.1.0 |
| zod | zod@4.6.7 |
| @eslint-community/eslint-utils/eslint-visitor-keys | eslint-visitor-keys@3.4.3 |
| @eslint/eslintrc/globals | globals@14.0.0 |
| @tailwindcss/node/magic-string | magic-string@1.4.5 |
| @tailwindcss/oxide-wasm32-wasi/@emnapi/core | @emnapi/core@1.11.3 |
| @tailwindcss/oxide-wasm32-wasi/@emnapi/runtime | @emnapi/runtime@1.11.3 |
| @tailwindcss/oxide-wasm32-wasi/@emnapi/wasi-threads | @emnapi/wasi-threads@1.2.3 |
| @tailwindcss/oxide-wasm32-wasi/@napi-rs/wasm-runtime | @napi-rs/wasm-runtime@1.2.7 |
| @tailwindcss/oxide-wasm32-wasi/@tybys/wasm-util | @tybys/wasm-util@0.10.3 |
| @tailwindcss/oxide-wasm32-wasi/tslib | tslib@2.8.1 |
| @tanstack/devtools-bundler-core/chalk | chalk@5.6.2 |
| @tanstack/devtools-bundler-core/picomatch | picomatch@4.0.5 |
| @tanstack/devtools-vite/chalk | chalk@5.6.2 |
| @tanstack/router-utils/@babel/generator | @babel/generator@7.29.8 |
| @tanstack/router-utils/@babel/parser | @babel/parser@7.29.9 |
| @tanstack/start-plugin-core/exsolve | exsolve@1.2.0 |
| @tanstack/start-plugin-core/source-map | source-map@0.7.6 |
| @testing-library/dom/aria-query | aria-query@5.3.0 |
| @testing-library/dom/dom-accessibility-api | dom-accessibility-api@0.5.16 |
| @typescript-eslint/eslint-plugin/ignore | ignore@7.0.6 |
| @typescript-eslint/typescript-estree/minimatch | minimatch@11.0.9 |
| @typescript-eslint/typescript-estree/semver | semver@7.8.5 |
| @typescript-eslint/visitor-keys/eslint-visitor-keys | eslint-visitor-keys@5.0.1 |
| cssstyle/cssom | cssom@0.3.8 |
| h3/srvx | srvx@0.12.4 |
| h3-v2/rou3 | rou3@0.8.1 |
| oxc-parser/@oxc-project/types | @oxc-project/types@0.120.0 |
| pretty-format/ansi-styles | ansi-styles@5.2.0 |
| pretty-format/react-is | react-is@17.0.2 |
| prop-types/react-is | react-is@16.13.1 |
| rolldown/@rolldown/pluginutils | @rolldown/pluginutils@1.0.1 |
| tinyglobby/picomatch | picomatch@4.0.5 |
| unplugin/@rolldown/pluginutils | @rolldown/pluginutils@1.0.1 |
| @tailwindcss/node/magic-string/@jridgewell/sourcemap-codec | @jridgewell/sourcemap-codec@1.6.0 |
| @typescript-eslint/typescript-estree/minimatch/brace-expansion | brace-expansion@5.0.12 |
| @typescript-eslint/typescript-estree/minimatch/brace-expansion/balanced-match | balanced-match@4.0.4 |
