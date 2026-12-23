---
title: 社区与支持
description: Bowl 官方社区渠道、问题反馈指南以及开源许可证说明。
lead: 通过 GitHub 与 Telegram 联系 Bowl 维护者和社区用户，了解提交高质量故障报告所需的信息以及项目的开源许可协议。
---

## 官方渠道

Bowl 维护以下官方公开渠道：

- **GitHub Issues**：在 [starsrc/Bowl Issues](https://github.com/starsrc/Bowl/issues) 反馈故障、提出需求并与维护者协作。Bowl 仅接受 Issue，不接受外部 Pull Request。
- **Telegram 交流群**：在 [Bowl Telegram 群组](https://t.me/ai_infra_bowl) 提问、交流使用实践并与维护者和其他运维人员讨论。
- **源码仓库**：在 [starsrc/Bowl](https://github.com/starsrc/Bowl) 浏览源码与提交历史。

> [!NOTE]
> Bowl 仅通过 GitHub Issues 接受协作与贡献（不接受外部 Pull Request），且当前未运营官方 Discord 服务器、Slack 工作区、邮件列表或 GitHub Discussions。

## 提交故障报告

为帮助维护者更快定位问题、减少反复追问，在提交 GitHub Issue 时尽量附上以下信息：

1. **运行环境**：操作系统、CPU 架构（`x86_64` 或 `aarch64`）、Linux 内核版本（`uname -a`）、PostgreSQL 版本以及 Firecracker 版本（使用 `--driver firecracker` 时）。
2. **源码与构建信息**：本地仓库执行 `git rev-parse HEAD` 的输出，以及实际使用的驱动（`firecracker` 或 `mock`）。
3. **配置详情**：`bowl.yaml` 及相关的 `BOWL_*` 环境变量，**务必脱敏移除所有密码、密钥和 `egress.master_key`**。
4. **健康状态与日志**：`bowl health` 的输出，以及相关的 `bowld` 标准错误日志（如有失败请求的 `trace_id` 一并提供）。
5. **最小复现步骤**：触发问题的完整 `bowl` 命令或 `/v1/` HTTP 请求，以及观察到的错误输出和退出码。

> [!CAUTION]
> 切勿在公开的 GitHub Issue 或 Telegram 群组中粘贴数据库密码、`egress.master_key`、真实 API 密钥或有效的入口令牌。

## 开源许可证

Bowl 基于 **MIT License** 开源（`Copyright (c) 2026 starsrc`）。完整许可条款参见 [GitHub 上的 LICENSE 文件](https://github.com/starsrc/Bowl/blob/main/LICENSE)。

## 下一步

- 在 [常见问题（FAQ）](/zh/docs/faq/) 中查阅常见故障排查方法。
- 在 [从源码构建与参与贡献](/zh/docs/development/) 中搭建本地开发环境并查看仅通过 Issue 协作的说明。
