# What JetBrains’ plugin verifier says

The [IntelliJ Plugin Verifier](https://github.com/JetBrains/intellij-plugin-verifier) is the check that JetBrains’ Marketplace runs on every plugin.
It reads the plugin and an IDE, looks up every class, method and field that the plugin uses, and starts neither of them. Version 1.411,
22 December 2026:

| IDE | Build | Verdict |
| --- | --- | --- |
| IntelliJ IDEA 2026.3.2, open-source build for Linux | IC-263.9005.84 | **Compatible.** Can probably be switched on and off without a restart |
| PyCharm 2026.3.2, open-source build for Linux | PC-263.9005.85 | **Compatible.** Can probably be switched on and off without a restart |
| IntelliJ IDEA 2026.2.4, open-source build for Linux | IC-262.11879.100 | **Compatible.** Can probably be switched on and off without a restart |
| PyCharm 2026.2.4, open-source build for Linux | PC-262.11879.98 | **Compatible.** Can probably be switched on and off without a restart |

It lists no use of deprecated, experimental or internal API.

The plugin was `receipts-1.0.0.zip` with SHA-256 `806d998f39b2997a1ff1088ed16fac7b2e8211738374be1b1303f2c3e4c82172`. Built with the libraries of
any of the four, and with Python 3.9 as well as 3.13, the file is the same to the last byte.

Repeat it with any installed IDE:

```sh
python3 jetbrains/build.py /Applications/WebStorm.app --verifier verifier-cli-1.411-all.jar
```
