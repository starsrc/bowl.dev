---
title: HTTP API 参考
description: bowld 控制面 /v1/ HTTP API 的传输约定、错误格式与完整接口索引。
lead: bowld 通过本地 Unix 域套接字或可选 TCP 监听地址提供 /v1/ JSON HTTP API。使用本参考在脚本或后端服务中直接调用 Bowl。
---

## 传输约定、链路追踪与限制

默认情况下，`bowld` 在本地 Unix 域套接字（`/tmp/bowl/bowld.sock`，权限 `0600`）上提供 `/v1/` API。需要通过 TCP 监听时，在 `bowl.yaml` 中配置 `listen_addr`。

- **身份认证**：`/v1/` API 不包含内置认证或 TLS。保留默认本地 Unix 域套接字，或在 `listen_addr` 前端部署带认证的 TLS 反向代理。
- **请求体上限**：JSON 请求体最大为 16 MiB。
- **分布式追踪**：每个响应都会回传 W3C `traceparent` 与 `X-Request-ID` 响应头。请求中携带 `traceparent` 或 `X-Request-ID` 时，`bowld` 会将该追踪 ID 透传至日志、后台任务及沙箱内的 `bowl-agent` 调用。
- **Go 客户端说明**：Bowl 内置的 Go 客户端位于 `internal/control/client`，并未作为可供外部 Go 模块导入的公开 SDK 发布。外部程序可直接调用 `/v1/` HTTP 接口。

使用 `curl` 通过默认 Unix 域套接字发起请求：

```bash
curl --unix-socket /tmp/bowl/bowld.sock http://localhost/v1/health
```

## 错误格式与状态码

所有错误响应均返回包含 `error` 字段的 JSON 对象：

```json
{
  "error": {
    "code": "conflict",
    "message": "merge conflict on target branch",
    "errno": "",
    "conflicts": [
      {
        "path": "/app/config.json",
        "reason": "modify/modify"
      }
    ]
  }
}
```

其中，`errno` 字段仅在 FUSE 桥接出错时出现，`conflicts` 字段仅在三方合并冲突时出现。

| 错误码 | HTTP 状态码 | 含义 |
| --- | --- | --- |
| `invalid_input` | `400` | JSON 格式错误、缺少必填字段或参数非法 |
| `forbidden` | `403` | 策略或权限禁止当前操作 |
| `not_found` | `404` | 请求的资源不存在 |
| `conflict` | `409` | 状态冲突或合并冲突 |
| `already_exists` | `409` | 资源 ID、名称或标签已存在 |
| `mount_active` | `409` | 目标分支存在活跃的读写挂载 |
| `commit_not_ready` | `409` | 提交的层缓存仍在构建中（`status` 尚未达到 `success`） |
| `not_running` | `409` | 沙箱不处于 `running` 状态 |
| `quota_exceeded` | `413` | 写入超出数据卷的 `max_bytes` 或 `max_files` 配额 |
| `commit_failed` | `422` | 提交缓存构建失败 |
| `integrity_mismatch` | `422` | 摘要或完整性校验失败 |
| `internal` | `500` | 服务端内部异常 |
| `unsupported` | `501` | 当前平台或驱动不支持该功能 |
| `upstream_error` | `502` | 镜像仓库、客体代理或上游依赖调用失败 |

## 系统与镜像接口

| 方法与路径 | 状态码 | 请求体或查询参数 | 说明 |
| --- | --- | --- | --- |
| `GET /v1/health` | `200`（异常时 `503`） | — | 返回守护进程健康状态、驱动类型、数据库连接池统计、任务计数以及活跃沙箱与挂载数 |
| `POST /v1/gc` | `200` | — | 执行垃圾回收，清理未被引用的镜像与存储层 |
| `POST /v1/images/pull` | `200` | `{"ref", "platform?", "policy?"}` | 拉取 OCI 镜像 |
| `GET /v1/images` | `200` | — | 列出本地已缓存镜像 |
| `GET /v1/images/inspect` | `200` | `?ref=REF&platform=PLATFORM` | 查看镜像详情 |
| `POST /v1/images/tag` | `200` | `{"digest", "ref", "platform?"}` | 为镜像摘要打标签 |
| `GET /v1/images/tags` | `200` | — | 列出镜像标签 |
| `DELETE /v1/images` | `200` | `?ref=REF&platform=PLATFORM&force=BOOL` | 删除标签或镜像 |
| `POST /v1/images/prune` | `200` | — | 清理未被引用的镜像 |

## 数据卷接口

### 数据卷、分支、提交、标签、差异对比与合并

| 方法与路径 | 状态码 | 请求体或查询参数 | 说明 |
| --- | --- | --- | --- |
| `POST /v1/volumes` | `201` | `?wait=BOOL`；`{"id?", "name?", "kind?", "image_ref?", "platform?", "pull_policy?", "default_branch?", "quota?", "message?", "author?"}` | 创建 `data` 或 `rootfs` 数据卷 |
| `GET /v1/volumes` | `200` | — | 列出所有数据卷 |
| `GET /v1/volumes/{id}` | `200` | — | 查看数据卷详情 |
| `PATCH /v1/volumes/{id}/quota` | `200` | `{"max_bytes", "max_files"}` | 更新数据卷配额 |
| `DELETE /v1/volumes/{id}` | `204` | — | 删除数据卷 |
| `POST /v1/volumes/{id}/branches` | `201` | `{"name", "from_ref"}` | 创建分支 |
| `GET /v1/volumes/{id}/branches` | `200` | — | 列出所有分支 |
| `GET /v1/volumes/{id}/branch` | `200` | `?name=BRANCH` | 查看分支详情 |
| `DELETE /v1/volumes/{id}/branch` | `204` | `?name=BRANCH` | 删除分支 |
| `POST /v1/volumes/{id}/branch/reset` | `200` | `{"name", "target_ref", "prune?"}` | 将分支重置到目标引用 |
| `POST /v1/volumes/{id}/branch/discard` | `200` | `{"name"}` | 丢弃分支可写上层中未提交的写入 |
| `POST /v1/volumes/{id}/commit` | `201` | `?wait=BOOL`；`{"branch", "expected_parent?", "message?", "author?"}` | 将分支中未提交的写入生成提交 |
| `GET /v1/volumes/{id}/commits/{commit_id}` | `200` | — | 查看提交及其缓存状态 |
| `POST /v1/volumes/{id}/commits/{commit_id}/wait` | `200` | — | 阻塞等待提交缓存状态变为 `success` 或 `failed` |
| `POST /v1/volumes/{id}/commits/{commit_id}/retry-cache` | `200` | `{"bypass_dependency?", "reset_attempts?"}` | 重试失败的提交缓存构建任务 |
| `GET /v1/volumes/{id}/log` | `200` | `?ref=REF&limit=N&offset=N` | 查询提交历史 |
| `GET /v1/volumes/{id}/resolve` | `200` | `?ref=REF` | 将引用解析为具体提交 |
| `POST /v1/volumes/{id}/tags` | `201` | `{"name", "target_ref", "message?"}` | 创建标签 |
| `GET /v1/volumes/{id}/tags` | `200` | — | 列出所有标签 |
| `GET /v1/volumes/{id}/tag` | `200` | `?name=TAG` | 查看标签详情 |
| `DELETE /v1/volumes/{id}/tag` | `204` | `?name=TAG` | 删除标签 |
| `GET /v1/volumes/{id}/diff` | `200` | `?base=REF&target=REF&subpath=PATH` | 对比两个引用的文件差异 |
| `POST /v1/volumes/{id}/merge` | `200` | `?wait=BOOL`；`{"target_branch", "source_ref", "subpath?", "strategy?", "no_fast_forward?", "message?", "author?"}` | 执行三方合并 |

### 直接文件访问与挂载租约

| 方法与路径 | 状态码 | 请求体或查询参数 | 说明 |
| --- | --- | --- | --- |
| `GET /v1/volumes/{id}/fs/stat` | `200` | `?ref=REF&path=PATH` | 获取文件或目录属性 |
| `GET /v1/volumes/{id}/fs/ls` | `200` | `?ref=REF&path=PATH` | 列出目录项 |
| `GET /v1/volumes/{id}/fs/file` | `200` | `?ref=REF&path=PATH` | 下载文件原始字节流（`application/octet-stream`） |
| `PUT /v1/volumes/{id}/fs/file` | `204` | `?branch=BRANCH&path=PATH&mode=OCTAL`；原始文件字节流 | 向分支的可写上层写入文件 |
| `DELETE /v1/volumes/{id}/fs/path` | `204` | `?branch=BRANCH&path=PATH` | 从分支的可写上层删除文件或目录 |
| `GET /v1/volumes/{id}/mounts` | `200` | — | 列出活跃的挂载租约 |
| `POST /v1/volumes/{id}/mounts` | `201` | `{"branch?", "subpath?", "mode", "holder_kind?", "holder_id", "ttl_seconds?"}` | 申请挂载租约 |
| `POST /v1/volumes/{id}/mounts/{mount_id}/heartbeat` | `200` | `{"ttl_seconds?"}` | 续期活跃挂载租约 |
| `DELETE /v1/volumes/{id}/mounts/{mount_id}` | `204` | — | 释放挂载租约 |

在 Linux 宿主机执行 `bowl volume mount` 时，FUSE 客户端还会调用 `/v1/volumes/{id}/mounts/{mount_id}/fs/` 下的 POSIX RPC 接口：`GET statfs`、`GET lookup`、`GET attr`、`PATCH attr`、`GET readdir`、`GET readlink`、`POST create`、`POST mkdir`、`POST symlink`、`POST mknod`、`POST link`、`POST unlink`、`POST rmdir`、`POST rename`、`GET data`（单次上限 32 MiB）、`PUT data`、`POST sync`、`GET xattr`、`PUT xattr`（上限 1 MiB）、`DELETE xattr` 与 `GET xattrs`。

## 沙箱接口

| 方法与路径 | 状态码 | 请求体或查询参数 | 说明 |
| --- | --- | --- | --- |
| `POST /v1/sandboxes` | `201` | `CreateSandboxRequest` JSON（支持 `existing` 或 `new_volume`、算力规格、`egress_policy_id`、`inline_egress`、`inline_secrets`、`exposed_ports`、`ingress`、`env`） | 创建并启动沙箱 |
| `GET /v1/sandboxes` | `200` | `?all=BOOL` | 列出运行中的沙箱（`all=true` 时包含已停止的沙箱） |
| `GET /v1/sandboxes/{id}` | `200` | — | 查看沙箱详情 |
| `DELETE /v1/sandboxes/{id}` | `204` | — | 停止并移除沙箱 |
| `POST /v1/sandboxes/{id}/exec` | `200` | `{"command", "args?", "env?", "workdir?", "stdin?", "timeout_ms?"}` | 在沙箱内执行命令（JSON 中的 `stdin`、`stdout` 与 `stderr` 采用 Base64 编码） |
| `POST /v1/sandboxes/{id}/commit` | `201` | `?wait=BOOL`；`{"message?", "author?"}` | 为运行中的沙箱生成崩溃一致的在线快照 |
| `POST /v1/sandboxes/{id}/fork` | `201` | `ForkSandboxRequest` JSON（`new_branch` 必填；可选覆盖 `commit_before_fork`、算力规格、出口、入口与 `env`） | 将沙箱派生（fork）到新分支 |
| `POST /v1/sandboxes/{id}/ingress-token` | `200` | `{"ttl_seconds?"}` | 签发短期 HMAC-SHA256 入口令牌并返回暴露端口的 URL |

> [!NOTE]
> 除通过 `egress_policy_id` 引用可复用的出口策略外，`POST /v1/sandboxes` 与 `POST /v1/sandboxes/{id}/fork` 还支持直接传入内联的 `inline_egress` 和 `inline_secrets`。

## 出口管控接口

| 方法与路径 | 状态码 | 请求体或查询参数 | 说明 |
| --- | --- | --- | --- |
| `POST /v1/egress/policies` | `201` | `{"id?", "name", "default_action?", "allow_domains?", "deny_domains?", "allow_cidrs?", "deny_cidrs?", "allowed_ports?", "allow_private_ips?", "secret_ids?"}` | 创建出口策略 |
| `GET /v1/egress/policies` | `200` | — | 列出所有出口策略 |
| `GET /v1/egress/policies/{id}` | `200` | — | 查看出口策略 |
| `PUT /v1/egress/policies/{id}` | `200` | `{"name", "default_action", "allow_domains?", "deny_domains?", "allow_cidrs?", "deny_cidrs?", "allowed_ports?", "allow_private_ips"}` | 全量替换出口策略 |
| `DELETE /v1/egress/policies/{id}` | `204` | — | 删除出口策略 |
| `POST /v1/egress/policies/{id}/secrets/{secret_id}` | `204` | — | 将密钥绑定到策略 |
| `DELETE /v1/egress/policies/{id}/secrets/{secret_id}` | `204` | — | 解除策略与密钥的绑定 |
| `POST /v1/egress/secrets` | `201` | `{"id?", "name", "placeholder", "value", "allowed_hosts", "header_names"}` | 创建加密密钥 |
| `GET /v1/egress/secrets` | `200` | — | 列出密钥（仅返回元数据） |
| `GET /v1/egress/secrets/{id}` | `200` | — | 查看密钥（仅返回元数据） |
| `PUT /v1/egress/secrets/{id}` | `200` | `{"name", "placeholder", "value?", "allowed_hosts", "header_names"}` | 更新密钥 |
| `DELETE /v1/egress/secrets/{id}` | `204` | — | 删除密钥 |
| `GET /v1/egress/audit` | `200` | `?sandbox_id=ID&decision=DECISION&limit=N&offset=N` | 查询脱敏后的出口审计事件 |

## 后台任务与异步轮询

创建数据卷、生成提交以及执行合并都会触发异步的 `build_layer_cache` 后台任务。提交初始处于 `processing` 状态，在压缩目录树与 ext4 元数据缓存构建完成后转为 `success`（出错时转为 `failed`）。

你可以通过两种方式等待缓存构建完成：

- 在 `POST /v1/volumes`、`POST /v1/volumes/{id}/commit`、`POST /v1/volumes/{id}/merge` 或 `POST /v1/sandboxes/{id}/commit` 上附加查询参数 `?wait=true`。
- 调用 `POST /v1/volumes/{id}/commits/{commit_id}/wait`，或轮询 `GET /v1/volumes/{id}/commits/{commit_id}` 与 `GET /v1/tasks/{id}`。

| 方法与路径 | 状态码 | 请求体或查询参数 | 说明 |
| --- | --- | --- | --- |
| `GET /v1/tasks` | `200` | `?module=MOD&kind=KIND&status=STATUS&limit=N&offset=N` | 列出后台任务 |
| `GET /v1/tasks/{id}` | `200` | — | 查看任务详情 |
| `GET /v1/tasks/{id}/logs` | `200` | `?limit=N` | 查看任务执行尝试日志 |
| `POST /v1/tasks/{id}/retry` | `200` | `{"bypass_dependency?", "reset_attempts?"}` | 重试失败的任务 |

## 管理与可观测性接口

配置 `observability.admin_addr` 后，`bowld` 会启动独立的无认证管理服务并暴露以下接口：

| 方法与路径 | 说明 |
| --- | --- |
| `GET /metrics` | Prometheus 文本格式指标，覆盖 Go 运行时、HTTP、对象存储、数据卷、`vhost-user-blk`、PostgreSQL 连接池、任务、沙箱、出口与入口 |
| `GET /debug/pprof/` | 标准 Go 性能剖析接口（`cmdline`、`profile`、`symbol` 与 `trace`） |
| `POST /debug/flight-recorder` | 在 `observability.flight_recorder_enabled` 为 `true` 时导出 Go `runtime/trace` 飞行记录快照（`bowl-flight-trace.out`，两次导出间隔 30 秒冷却期） |

## 下一步

- 在 [配置文件参考](/zh/docs/reference/configuration/) 中配置守护进程监听地址与超时参数。
- 在 [监控与日常运维](/zh/docs/operations/monitoring/) 中了解指标监控与失败任务排查方法。
