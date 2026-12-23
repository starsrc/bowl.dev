---
title: 命令行参考
description: bowl、bowld 与 bowl-agent 的完整命令、参数及退出码参考。
lead: 使用 bowl 命令行客户端管理镜像、版本化数据卷、沙箱、出口规则和后台任务。本页同时列出退出码以及 bowld 与 bowl-agent 的启动参数。
---

## 全局参数与传输方式选择

所有 `bowl` 子命令都支持以下全局参数。在本页的命令语法中，`UPPER_SNAKE_CASE` 占位符表示你需要提供的实际值，方括号（`[...]`）表示可选参数。

| 参数 | 短参数 | 环境变量 | 配置项 | 默认值 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `--config PATH` | `-c` | `BOWL_CONFIG` | — | 自动查找 | YAML 配置文件路径 |
| `--host URL` | — | `BOWL_HOST`、`BOWL_CLIENT_HOST` | `client.host` | `""` | 控制面 HTTP 或 HTTPS 基础 URL（省略协议时自动补全 `http://`） |
| `--socket PATH` | — | `BOWL_SOCKET`、`BOWL_CLIENT_SOCKET` | `client.socket` | `/tmp/bowl/bowld.sock` | 控制面 Unix 域套接字路径 |
| `--json` | — | `BOWL_JSON`、`BOWL_CLIENT_JSON` | `client.json` | `false` | 以格式化的原始 JSON 输出结果 |
| `--quiet` | `-q` | `BOWL_QUIET`、`BOWL_CLIENT_QUIET` | `client.quiet` | `false` | 仅输出主要 ID 或名称 |

`bowl` 按以下顺序（优先级从高到低）确定控制面连接方式：

1. `--host`
2. `--socket`
3. `BOWL_HOST` 或 `BOWL_CLIENT_HOST`
4. `BOWL_SOCKET` 或 `BOWL_CLIENT_SOCKET`
5. `bowl.yaml` 中的 `client.host`
6. `bowl.yaml` 中的 `client.socket`
7. `bowl.yaml` 中的 `unix_socket`
8. `/tmp/bowl/bowld.sock`

> [!NOTE]
> 当前构建中的 `bowl` 未提供 `version` 子命令或 `--version` 参数。

## 退出码

`bowl` 将 API 与客户端错误映射为固定的进程退出码，便于脚本按失败类型准确处理。

| 退出码 | 含义 |
| --- | --- |
| `0` | 命令执行成功 |
| `1` | 通用错误、服务端错误或网络错误 |
| `2` | 参数无效、用法错误或输入不合法（`HTTP 400`） |
| `3` | 资源不存在（`HTTP 404`） |
| `4` | 状态冲突、资源已存在、存在活跃挂载、提交尚未就绪或沙箱未运行（`HTTP 409`） |
| `124` | `bowl sandbox exec` 执行超时 |
| `N` | `bowl sandbox exec` 透传的沙箱内进程非零退出码 |

`bowld` 在执行 `--help` 或优雅退出时返回 `0`，遇到无效参数或配置错误时返回 `2`，运行时发生错误则返回 `1`。

## 系统命令

使用系统命令检查守护进程状态并回收未被引用的镜像层。

| 命令 | 说明 |
| --- | --- |
| `bowl health` | 检查控制面健康状态、当前驱动、数据库连接池统计、任务计数以及活跃沙箱与挂载数量 |
| `bowl gc` | 执行协调垃圾回收，清理未被引用的镜像与存储层 |

## 镜像命令

使用 `bowl image`（别名 `bowl img`）管理 OCI 镜像。概念与常见用法参见 [镜像管理](/zh/docs/features/images/)。

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl image pull REF` | — | `--platform OS/ARCH[/VARIANT]`、`--policy if_not_present\|always` | 从镜像仓库拉取 OCI 镜像 |
| `bowl image ls` | `list` | — | 列出本地已缓存镜像 |
| `bowl image inspect REF` | — | `--platform` | 查看镜像元数据、层信息与空间占用 |
| `bowl image tag DIGEST REF` | — | `--platform` | 为镜像摘要创建或更新本地标签 |
| `bowl image tags` | — | — | 列出本地镜像标签 |
| `bowl image rm REF` | `remove`、`delete` | `--platform`、`-f`/`--force` | 删除标签或镜像 |
| `bowl image prune` | — | — | 清理未被引用的镜像并回收存储层 |

## 数据卷命令

使用 `bowl volume`（别名 `bowl vol`）管理持久化 `data` 与 `rootfs` 数据卷、分支、提交、标签、差异对比、合并、宿主机文件操作以及 Linux FUSE 挂载。详细用法参见 [数据卷与版本控制](/zh/docs/features/volumes/) 和 [宿主机文件访问与挂载](/zh/docs/features/volume-files/)。

### 数据卷生命周期

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl volume create` | — | `--id`、`--name`、`--kind data\|rootfs`、`--image`、`--platform`、`--pull-policy if_not_present\|always\|never`、`--branch`、`--max-bytes`、`--max-files`、`-m`/`--message`、`--author`、`--wait` | 创建新的 `data` 或 `rootfs` 数据卷 |
| `bowl volume ls` | `list` | — | 列出所有数据卷 |
| `bowl volume inspect VOLUME_ID` | — | — | 查看数据卷元数据与配额 |
| `bowl volume quota VOLUME_ID` | — | `--max-bytes`、`--max-files` | 更新容量字节数与文件数配额 |
| `bowl volume rm VOLUME_ID` | `remove`、`delete` | — | 删除数据卷 |

### 分支管理

使用 `bowl volume branch`（别名 `bowl volume br`）管理数据卷上的分支。

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl volume branch create VOLUME_ID NAME [FROM_REF]` | — | `--from REF` | 从指定提交、标签或分支创建新分支 |
| `bowl volume branch ls VOLUME_ID` | `list` | — | 列出数据卷的所有分支 |
| `bowl volume branch inspect VOLUME_ID NAME` | — | — | 查看分支当前头提交与可写上层状态 |
| `bowl volume branch reset VOLUME_ID NAME TARGET_REF` | — | `--prune` | 将分支重置到目标引用，传入 `--prune` 时同时清理不可达提交 |
| `bowl volume branch discard VOLUME_ID NAME` | — | — | 丢弃分支可写上层中未提交的写入 |
| `bowl volume branch rm VOLUME_ID NAME` | `remove`、`delete` | — | 删除分支 |

### 提交、标签、差异对比与合并

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl volume commit VOLUME_ID` | — | `--branch`、`--expected-parent`、`-m`/`--message`、`--author`、`--wait` | 将分支中未提交的变更快照为不可变提交 |
| `bowl volume log VOLUME_ID` | — | `--ref`、`--limit`、`--offset` | 查看提交历史 |
| `bowl volume resolve VOLUME_ID [REF]` | — | `--ref` | 将分支名、标签名或提交 ID 解析为具体提交 |
| `bowl volume wait VOLUME_ID COMMIT_ID` | — | — | 等待提交的层缓存构建完成 |
| `bowl volume retry-cache VOLUME_ID COMMIT_ID` | — | `--bypass-dependency`、`--reset-attempts` | 重试失败的提交缓存构建任务 |
| `bowl volume tag create VOLUME_ID NAME TARGET_REF` | — | `-m`/`--message` | 创建指向指定提交的命名标签 |
| `bowl volume tag ls VOLUME_ID` | `list` | — | 列出数据卷的标签 |
| `bowl volume tag inspect VOLUME_ID NAME` | — | — | 查看标签详情 |
| `bowl volume tag rm VOLUME_ID NAME` | `remove`、`delete` | — | 删除标签 |
| `bowl volume diff VOLUME_ID BASE_REF TARGET_REF` | — | `--subpath PATH` | 对比两个引用之间的文件系统变更 |
| `bowl volume merge VOLUME_ID` | — | `--target BRANCH`、`--source REF`、`--subpath PATH`、`--strategy fail\|ours\|theirs`、`--no-ff`、`-m`/`--message`、`--author`、`--wait` | 将源引用三方合并到目标分支 |

### 宿主机文件访问与 FUSE 挂载

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl volume fs ls VOLUME_ID [PATH]` | `list` | `--ref`（必填） | 列出目录内容 |
| `bowl volume fs stat VOLUME_ID PATH` | — | `--ref`（必填） | 查看文件或目录属性 |
| `bowl volume fs cat VOLUME_ID PATH` | — | `--ref`（必填） | 将文件内容输出到标准输出 |
| `bowl volume fs write VOLUME_ID PATH` | — | `--branch`（必填）、`--mode OCTAL`（默认 `0644`）、`-f`/`--file PATH` | 从标准输入或本地文件写入分支的可写上层 |
| `bowl volume fs rm VOLUME_ID PATH` | `remove`、`delete` | `--branch`（必填） | 从分支的可写上层删除文件或目录 |
| `bowl volume mount VOLUME_ID MOUNTPOINT` | — | `--branch`（默认 `main`）、`--subpath`（默认 `/`）、`--ro`、`--wait` | 在 Linux 宿主机上将数据卷分支挂载到本地目录（前台运行，收到 `SIGINT` 或 `SIGTERM` 后卸载） |
| `bowl volume mounts VOLUME_ID` | — | — | 列出数据卷当前的活跃挂载租约 |

## 沙箱命令

使用 `bowl sandbox`（别名 `bowl sb`）管理隔离的 microVM 沙箱。生命周期详情参见 [沙箱](/zh/docs/features/sandboxes/)。

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl sandbox create` | — | `--id`、`--volume`、`--branch`、`--ro`、`--image`、`--volume-name`、`--max-bytes`、`--max-files`、`--vcpu`（默认 `1`）、`--mem`（默认 `256` MiB）、`--egress-policy`、`--expose PORT`（可重复）、`--ingress-public`、`--ingress-max-conns`、`--ingress-max-bytes-per-sec`、`-e`/`--env K=V`（可重复） | 基于已有 `rootfs` 数据卷或 OCI 镜像创建并启动沙箱 |
| `bowl sandbox ls` | `list` | `-a`/`--all` | 列出运行中的沙箱（传入 `-a` 可包含已停止的沙箱） |
| `bowl sandbox inspect SANDBOX_ID` | — | — | 查看沙箱配置、运行状态、出口绑定信息与入口摘要 |
| `bowl sandbox rm SANDBOX_ID` | `remove`、`delete` | — | 停止并移除沙箱（不会自动提交未保存的 rootfs 变更） |
| `bowl sandbox exec SANDBOX_ID -- COMMAND [ARGS...]` | — | `--workdir`、`-e`/`--env K=V`（可重复）、`--timeout`（默认 `30s`）、`-i`/`--stdin` | 在运行中的沙箱内执行单条命令 |
| `bowl sandbox commit SANDBOX_ID` | — | `-m`/`--message`、`--author`、`--wait` | 在不停止沙箱的情况下冻结 rootfs、生成在线快照并解冻 |
| `bowl sandbox fork SANDBOX_ID` | — | `--branch`（必填）、`--id`、`--commit`、`-m`/`--message`、`--author`、`--ro`、`--vcpu`、`--mem`、`--egress-policy`、`--expose PORT`（可重复）、`--ingress-public`、`--ingress-max-conns`、`--ingress-max-bytes-per-sec`、`-e`/`--env K=V`（可重复） | 将沙箱派生（fork）到新的数据卷分支 |
| `bowl sandbox ingress-token SANDBOX_ID` | — | `--ttl DURATION`（默认 `15m`） | 签发短期有效的 HMAC-SHA256 入口令牌并输出各暴露端口的访问 URL |

> [!TIP]
> 当标准输入未连接到交互终端时，`bowl sandbox exec` 会自动读取标准输入。需要显式读取标准输入时，传入 `-i`。

## 出口管控命令

使用 `bowl egress` 管理默认拒绝的出口（egress）策略、加密密钥和审计日志。完整配置流程参见 [出口管控与密钥注入](/zh/docs/features/egress/)。

### 出口策略

使用 `bowl egress policy`（别名 `bowl egress pol`）管理出站网络策略。

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl egress policy create` | — | `--id`、`--name`、`--default-action allow\|deny`、`--allow-domain`、`--deny-domain`、`--allow-cidr`、`--deny-cidr`、`--allowed-port`、`--allow-private-ips`、`--secret` | 创建出口策略 |
| `bowl egress policy ls` | `list` | — | 列出所有出口策略 |
| `bowl egress policy inspect POLICY_ID` | — | — | 查看策略详情及已绑定的密钥 |
| `bowl egress policy update POLICY_ID` | — | `--name`、`--default-action`、`--allow-domain`、`--deny-domain`、`--allow-cidr`、`--deny-cidr`、`--allowed-port`、`--allow-private-ips` | 全量替换出口策略定义（未传入的可选字段会被清空） |
| `bowl egress policy rm POLICY_ID` | `remove`、`delete` | — | 删除出口策略 |
| `bowl egress policy bind POLICY_ID SECRET_ID` | — | — | 将密钥绑定到策略 |
| `bowl egress policy unbind POLICY_ID SECRET_ID` | — | — | 解除策略与密钥的绑定 |

### 出口密钥与审计日志

使用 `bowl egress secret`（别名 `bowl egress sec`）管理由出口代理注入的密钥，使用 `bowl egress audit` 查询记录的出站流量事件。

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl egress secret create` | — | `--id`、`--name`、`--placeholder`、`--value`、`--value-stdin`、`--allowed-host`、`--header` | 创建加密密钥（占位符长度至少 8 个字符；`--allowed-host` 与 `--header` 为必填项） |
| `bowl egress secret ls` | `list` | — | 列出密钥（仅返回元数据，永不返回明文值） |
| `bowl egress secret inspect SECRET_ID` | — | — | 查看密钥元数据 |
| `bowl egress secret update SECRET_ID` | — | `--name`、`--placeholder`（必填）、`--value`、`--value-stdin`、`--allowed-host`（必填）、`--header`（必填） | 更新密钥元数据或值（每次更新都必须提供 `--placeholder`、`--allowed-host` 与 `--header`） |
| `bowl egress secret rm SECRET_ID` | `remove`、`delete` | — | 删除密钥 |
| `bowl egress audit` | — | `--sandbox`、`--decision`、`--limit`（默认 `100`）、`--offset` | 查询脱敏后的出口审计事件 |

## 后台任务命令

使用 `bowl task` 查看和重试缓存构建及层回收后台任务。

| 命令 | 别名 | 参数 | 说明 |
| --- | --- | --- | --- |
| `bowl task ls` | `list` | `--module`、`--kind`、`--status`、`--limit`、`--offset` | 列出后台任务 |
| `bowl task inspect TASK_ID` | — | — | 查看任务载荷、状态、租约与错误信息 |
| `bowl task logs TASK_ID` | — | `--limit` | 查看任务历次执行尝试的日志 |
| `bowl task retry TASK_ID` | — | `--bypass-dependency`、`--reset-attempts` | 重试失败的任务 |

## 守护进程与客体代理参数

### `bowld` 启动参数

`bowld` 接受 `--config PATH`（对应环境变量 `BOWL_CONFIG`），并为除 `firecracker.default_net_rx_rate.*`、`firecracker.default_net_tx_rate.*` 与 `client.*` 之外的每一个配置项提供同名命令行参数。传入 `--config ""` 可禁用默认的配置文件自动查找。

完整的 `bowld` 参数、默认值及环境变量映射参见 [配置文件参考](/zh/docs/reference/configuration/)。

### `bowl-agent` 启动参数

`bowl-agent` 运行在 Firecracker microVM 内部，通过 `virtio-vsock` 与 `bowld` 通信。

| 参数 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `--port` | uint | `5200` | 控制面 RPC 服务监听的 vsock 端口（`health`、`bootstrap`、`exec`、`freeze`、`thaw`） |
| `--listen-unix` | string | `""` | 可选的本地测试用 Unix 域套接字路径 |
| `--ingress-port` | uint | `5201` | 沙箱入口桥接服务监听的 vsock 端口 |
| `--ingress-listen-unix` | string | `""` | 可选的入口本地测试用 Unix 域套接字路径 |
| `--ca-cert-path` | string | `/run/bowl-egress-ca.pem` | `bootstrap` 阶段写入临时出口 CA 证书的目标路径 |

## 下一步

- 在 [配置文件参考](/zh/docs/reference/configuration/) 中查阅所有 YAML 配置项与环境变量。
- 通过 [HTTP API 参考](/zh/docs/reference/http-api/) 直接调用控制面接口实现自动化集成。
