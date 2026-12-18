# App 协议与信息清单

本次只调整 App。后端 `base_config`、H5 与小程序保持原状。原型正文来源为 [联诚采信 App 原型](https://liancheng-prototype.pages.dev/app/)。

| App 路由类型 | 服务端配置 code | 原型页面 |
| --- | --- | --- |
| userSure | APP_USER_SURE_HTML | user-agreement |
| privates | APP_USER_PRIVATES | privacy-policy |
| cardSure | APP_USER_AUTH_CARD_HTML | realname-service-agreement |
| cpSure | APP_COMPANY_SURE_HTML | enterprise-service-agreement |
| cancelNotice | APP_ACCOUNT_CANCEL_HTML | account-cancel-notice |
| personalInfoCollect | APP_PERSONAL_INFO_COLLECT_HTML | personal-info-collection |
| thirdInfoShare | APP_THIRD_INFO_SHARE_HTML | third-party-sharing |
| communityGuidelines | 暂无接口，随包提供 | community-guidelines |

## 正文发布

App 读取 `GET /v1/common/{路由类型}` 的 `data.htmls`。为兼容仍在返回旧小程序条款的接口，约定配置 `comment` 首版为 `app:v1`，后续每次发布递增，如 `app:v2`。这是本次客户端新增的约定，测试服尚未配置。发布前先确认该配置是否与其他客户端共用。回滚已发布正文时把修订后的正文作为更高版本发布。

`htmls` 使用正文片段，不含网页外壳、脚本、样式块、表单或嵌入资源。支持标题、正文、列表、表格、折叠块和 HTTPS 政策链接。去标签后少于 50 字、缺少版本标记、带有旧版平台定义或请求失败时，使用最近已缓存的有效版本或随包正文 `src/pages/login/agreements/documents.json`。社区规范直接使用随包正文。正文版本与用户同意记录是两件事，当前没有实现版本变更后重新征求同意。

两份清单接口需登录，App 不缓存其返回内容。未发布配置时使用原生折叠列表，个人资料取自当前身份，第三方项目在 `src/pages/login/agreements/thirdParties.ts`。发布远程 HTML 会替换整份列表，包括本地详情跳转及当前账号状态，禁止把特定用户或原型的示例数据写入公共配置。若需后台维护条目且保留实时数据，应先约定结构化字段。

## 发布核对

- 运营主体、协议生效日期、企业认证收费和期限、社区举报与客服邮箱以最终审批为准。
- 阿里云市场三要素、四要素以采购订单核对实际信息接收方及其规则。华信短信暂列平台运营方和官网，需核实签约主体及专项隐私政策链接。
- 核实生产环境人脸核身与各推送通道开通状态，检查人脸核验单独授权流程。
- 首启、登录、绑定、认证和注销分别验证跳转与返回。注销须知的返回不勾选同意，也不提交注销。
