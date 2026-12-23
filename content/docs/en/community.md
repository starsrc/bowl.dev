---
title: Community and support
description: Official Bowl community channels, issue reporting guidelines, and open-source license information.
lead: Connect with Bowl maintainers and users on GitHub and Telegram, report bugs effectively, and review the project's open-source license.
---

## Official channels

Bowl maintains two official public channels:

- **GitHub Issues**: Report bugs, propose features, and collaborate with maintainers at [starsrc/Bowl Issues](https://github.com/starsrc/Bowl/issues). Bowl accepts issues only and doesn't accept external pull requests.
- **Telegram group**: Ask questions, share use cases, and chat with maintainers and other operators in the [Bowl Telegram group](https://t.me/ai_infra_bowl).
- **Source repository**: Browse the source code and commit history at [starsrc/Bowl](https://github.com/starsrc/Bowl).

> [!NOTE]
> Bowl accepts contributions through GitHub Issues only (no external pull requests) and doesn't operate an official Discord server, Slack workspace, mailing list, or GitHub Discussions forum.

## Reporting bugs

To help maintainers diagnose an issue without extra round trips, include the following details when you open a GitHub issue:

1. **Environment**: Operating system, CPU architecture (`x86_64` or `aarch64`), Linux kernel version (`uname -a`), PostgreSQL version, and Firecracker version (if using `--driver firecracker`).
2. **Commit or build details**: Output of `git rev-parse HEAD` from your source checkout and which driver (`firecracker` or `mock`) you ran.
3. **Configuration**: Your `bowl.yaml` and relevant `BOWL_*` environment variables with **all secrets, database passwords, and `egress.master_key` redacted**.
4. **Health and logs**: Output of `bowl health` and relevant `bowld` stderr log lines (including the `trace_id` from failed requests if available).
5. **Minimal reproduction**: Exact `bowl` commands or `/v1/` HTTP requests that trigger the problem, along with the observed error output and exit code.

> [!CAUTION]
> Never paste database passwords, `egress.master_key`, real API keys, or live ingress tokens into public GitHub issues or Telegram messages.

## License

Bowl is open-source software licensed under the **MIT License** (`Copyright (c) 2026 starsrc`). For the full license text, see the [LICENSE file on GitHub](https://github.com/starsrc/Bowl/blob/main/LICENSE).

## Next steps

- Check common troubleshooting questions in the [Frequently asked questions](/docs/faq/).
- Build Bowl from source and review the issue-only collaboration policy in [Build from source and contribute](/docs/development/).
