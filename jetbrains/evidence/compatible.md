# What JetBrains’ plugin verifier says

The [IntelliJ Plugin Verifier](https://github.com/JetBrains/intellij-plugin-verifier) is the check that JetBrains’ Marketplace runs on every plugin.
It reads the plugin and an IDE, looks up every class, method and field that the plugin uses, and starts neither of them. Version 1.411,
22 December 2026:

| IDE | Build | Verdict |
| --- | --- | --- |
| IntelliJ IDEA 2026.2.4, open-source build for Linux | IC-262.11879.100 | **Compatible.** Can be switched on and off without a restart |
| PyCharm 2026.2.4, open-source build for Linux | PC-262.11879.98 | **Compatible.** Can be switched on and off without a restart |

It lists no use of deprecated, experimental or internal API.

The plugin was `receipts-1.0.0.zip` with SHA-256 `ec5309ec637430e8cb6679e0c1922c82a53f3d965c25bc9fb97743bb44642a47`. Built with the libraries of
either IDE, the file is the same to the last byte.

Repeat it with any installed IDE:

```sh
python3 jetbrains/build.py /Applications/WebStorm.app --verifier verifier-cli-1.411-all.jar
```
