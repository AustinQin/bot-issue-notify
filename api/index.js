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
                    return new Response("Ignore: Not a new issue", { status: 200 });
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
                    return new Response("Webhook URL not found", { status: 500 });
                }

                const resp = await fetch(feishuWebhookUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(feishuBody)
                });

                const respText = await resp.text();
                // 简单记录飞书的返回结果，方便调试
                console.log("Feishu response:", respText);

                return new Response("OK", { status: 200 });
            } catch (e) {
                return new Response("Error: " + e.message, { status: 500 });
            }
        }
        return new Response("Please use POST", { status: 405 });
    },
};