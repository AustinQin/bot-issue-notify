export default {
    async fetch(request, env) {
        if (request.method === "POST") {
            try {
                const data = await request.json();

                // 解析 URL 参数
                const urlObj = new URL(request.url);
                const groupKey = urlObj.searchParams.get("key"); // 获取 ?key=...

                // --- 1. 数据提取 ---
                const obj = data.object_attributes || {};
                const project = data.project || {};
                // 为了安全起见，增加一些空值保护
                const title = obj.title || "无标题";
                const url = obj.url || "https://gitcode.com/"; // 默认跳转链接
                const user = data.user?.name || "匿名用户";
                const action = obj.action || "unknown"; // 获取动作
                const projectName = project.name || '-'

                // 仅处理新建 Issue (open)
                if (action !== "open") {
                    return new Response("Ignore: Not a new issue", {status: 200});
                }

                // --- 2. 构造飞书卡片消息 ---
                const feishuBody = {
                    "msg_type": "interactive",
                    "card": {
                        "config": {
                            "wide_screen_mode": true
                        },
                        "header": {
                            "template": "blue", // 标题颜色：blue, red, turquoise, yellow, etc.
                            "title": {
                                "tag": "plain_text",
                                "content": "🔔 GitCode 新 Issue 通知"
                            }
                        },
                        "elements": [
                            {
                                "tag": "div",
                                "text": {
                                    "tag": "lark_md", // 使用 Markdown 格式
                                    "content": `**标题:** ${title}\n**项目:** ${projectName}\n**用户:** ${user}`
                                }
                            },
                            {
                                "tag": "hr" // 分割线
                            },
                            {
                                "tag": "action",
                                "actions": [
                                    {
                                        "tag": "button",
                                        "text": {
                                            "tag": "plain_text",
                                            "content": "查看详情"
                                        },
                                        "type": "primary", // 按钮样式：primary (蓝), default (白), danger (红)
                                        "url": url // 点击跳转到 Issue 页面
                                    }
                                ]
                            }
                        ]
                    }
                };

                // --- 3. 发送给飞书 ---
                let feishuWebhookUrl = ''; // 默认值

                if (groupKey === "precision") {
                    feishuWebhookUrl = env.FEISHU_WEBHOOK_PRECISION;
                } else if (groupKey === "qinyong") {
                    feishuWebhookUrl = env.FEISHU_WEBHOOK_QIN;
                }

                if (!feishuWebhookUrl) {
                    return new Response("Webhook URL not found", {status: 500});
                }

                const resp = await fetch(feishuWebhookUrl, {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify(feishuBody)
                });

                const respText = await resp.text();
                // 简单记录飞书的返回结果，方便调试
                console.log("Feishu response:", respText);

                // --- 4. 自动回复 GitCode Issue ---
                const pathWithNamespace = project.path_with_namespace || '';
                const issueIid = obj.iid || obj.id;

                if (groupKey === "qinyong" && pathWithNamespace && issueIid && env.GITCODE_ACCOUNT_TOKEN) {

                    const body = `👋 您好，欢迎向 **${project.name}** 提交 Issue！

                        我们已收到您的反馈，感谢你对开源社区的支持。🎉
                        
                        📅 **处理时效：** 维护团队将在 **24 小时内** 查看并回复您的问题（工作日）。
                        🔍 **自助查询：** 在等待期间，建议您先查阅以下资料，可能已有解决方案：
                        - 📖 [DeepWiki](https://deepwiki.com/qianxiaoxixixi/MsInsightForEveryOne)
                        - 📝 [贡献者指南](https://gitcode.com/Ascend/msinsight/blob/master/CONTRIBUTING.md)
                        
                        🚨 **紧急联系：** 如果您的问题非常紧急，可通过以下方式联系我们：
                        - 📧 邮箱：[ liupengcheng8@huawei.com, liaoyan7@huawei.com ]
                        - 💬 微信： <a href="https://gitcode.com/Ascend/msinsight/blob/master/docs/zh/user_guide/figures/readme/xiaozhushou.png" style="display:inline-flex">
                                <img src="https://camo.githubusercontent.com/22bbaa8aaa1bd0d664b5374d133c565213636ae50831af284ef901724e420f8f/68747470733a2f2f696d672e736869656c64732e696f2f62616467652f5765436861742d3037433136303f7374796c653d666f722d7468652d6261646765266c6f676f3d776563686174266c6f676f436f6c6f723d7768697465" data-canonical-src="./docs/zh/user_guide/figures/readme/xiaozhushou.png" style="max-width: 100%;">
                            </a>
                        
                        请确保 Issue 描述清晰，包含复现步骤和日志，这将帮助我们更快定位问题。谢谢！`
                    try {
                        const [owner, repo] = pathWithNamespace.split('/');
                        const gitcodeApiUrl = `https://gitcode.com/api/v5/repos/${owner}/${repo}/issues/${issueIid}/comments`;

                        const gitcodeResp = await fetch(gitcodeApiUrl, {
                            method: "POST",
                            headers: {
                                "Content-Type": "application/json",
                                "Authorization": `Bearer ${env.GITCODE_ACCOUNT_TOKEN}`
                            },
                            body: JSON.stringify({
                                // V5 API 的参数名通常直接是 body
                                body: body
                            })
                        })

                        const gitcodeRespText = await gitcodeResp.text();
                        console.log("GitCode API response:", gitcodeRespText);
                    } catch (gitcodeError) {
                        console.error("GitCode API error:", gitcodeError.message);
                        // 不影响主流程，继续返回成功
                    }
                }

                return new Response("OK", {status: 200});
            } catch (e) {
                return new Response("Error: " + e.message, {status: 500});
            }
        }
        return new Response("Please use POST", {status: 405});
    },
};