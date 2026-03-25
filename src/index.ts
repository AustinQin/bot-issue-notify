/**
 * Cloudflare Worker for GitCode Issue Notification and Management.
 * Handles webhooks from GitCode to notify Feishu and auto-reply to issues.
 * Also includes a scheduled task to check for overdue issues.
 */

interface GitCodeUser {
	name: string;
	username: string;
}

interface GitCodeProject {
	id: number;
	name: string;
	path_with_namespace: string;
}

interface GitCodeIssue {
	id: number;
	iid: number;
	title: string;
	url: string;
	action: string;
	state: string;
	created_at: string;
	labels?: (string | { name: string })[];
	assignees?: GitCodeUser[];
	assignee?: GitCodeUser;
	html_url?: string;
}

interface GitCodeWebhookPayload {
	object_kind: string;
	event_type: string;
	user?: GitCodeUser;
	project?: GitCodeProject;
	object_attributes?: GitCodeIssue;
}

interface OverdueItem {
	title: string;
	url: string;
	days: number;
	maxDays: number;
	status: string;
	assignees: GitCodeUser[];
}

export default {
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);

		// Test backdoor: visit your-worker.dev/test-cron to trigger manually
		if (url.pathname === "/test-cron") {
			ctx.waitUntil(handleScheduled(env));
			return new Response("Cron Logic Triggered!");
		}

		if (request.method === "POST") {
			try {
				const data: GitCodeWebhookPayload = await request.json();
				return await handleWebhook(data, env);
			} catch (e: any) {
				console.error("Webhook processing error:", e.message);
				return new Response("Error: " + e.message, { status: 500 });
			}
		}

		return new Response("Please use POST", { status: 405 });
	},

	async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
		await handleScheduled(env);
	}
} satisfies ExportedHandler<Env>;

async function handleWebhook(data: GitCodeWebhookPayload, env: Env): Promise<Response> {
	const obj = data.object_attributes;
	const project = data.project;

	if (!obj || !project) {
		return new Response("Invalid payload", { status: 400 });
	}

	const title = obj.title || "无标题";
	const issueUrl = obj.url || "https://gitcode.com/";
	const user = data.user?.name || "匿名用户";
	const action = obj.action || "unknown";

	// Only process new issues (open)
	if (action !== "open") {
		return new Response("Ignore: Not a new issue", { status: 200 });
	}

	// 1. Send notification to Feishu
	await sendFeishuNotification(env.FEISHU_WEBHOOK, user, title, issueUrl);

	// 2. Auto-reply to GitCode Issue
	const pathWithNamespace = project.path_with_namespace;
	const issueIid = obj.iid || obj.id;

	if (pathWithNamespace && issueIid && env.GITCODE_ACCOUNT_TOKEN) {
		await replyToGitCodeIssue(pathWithNamespace, issueIid, project.name, env.GITCODE_ACCOUNT_TOKEN);
	}

	return new Response("OK", { status: 200 });
}

async function handleScheduled(env: Env) {
	const OWNER = "Ascend";
	const REPO = "msinsight";
	const RULES: Record<string, number> = { "usage": 2, "bug": 7, "feature": 30 };
	const EXCLUDE_LABELS = ["roadmap", "doc"];

	const today = new Date().getDay(); // 0-6, 0 is Sunday
	const isFeatureDay = today === 1; // Monday for feature reminders

	const gitcodeApiUrl = `https://gitcode.com/api/v5/repos/${OWNER}/${REPO}/issues?state=open&per_page=100`;

	try {
		const resp = await fetch(gitcodeApiUrl, {
			headers: { "Authorization": `Bearer ${env.GITCODE_ACCOUNT_TOKEN}` }
		});

		if (!resp.ok) {
			throw new Error(`GitCode API error: ${resp.status} ${await resp.text()}`);
		}

		const issues: GitCodeIssue[] = await resp.json();
		const now = Date.now();
		const overdueList: OverdueItem[] = [];

		for (const issue of issues) {
			const labels = (issue.labels || []).map(l => (typeof l === 'string' ? l : l.name));
			if (labels.some(l => EXCLUDE_LABELS.includes(l))) continue;

			let maxDays = Infinity;
			let isFeatureOnly = false;

			const matchedRules = Object.keys(RULES).filter(r => labels.includes(r));

			if (matchedRules.length > 0) {
				if (matchedRules.includes("feature") && !matchedRules.includes("usage") && !matchedRules.includes("bug")) {
					isFeatureOnly = true;
				}
				maxDays = Math.min(...matchedRules.map(r => RULES[r]));
			}

			if (isFeatureOnly && !isFeatureDay) continue;
			if (maxDays === Infinity) continue;

			const createdAt = new Date(issue.created_at).getTime();
			const diffDays = Math.floor((now - createdAt) / (1000 * 60 * 60 * 24));

			if (diffDays >= (maxDays - 1)) {
				let assignees = issue.assignees || [];
				if (assignees.length === 0 && issue.assignee) assignees = [issue.assignee];

				const status = diffDays >= maxDays ? "🔥已超期" : "⏳即将超时";

				overdueList.push({
					title: issue.title,
					url: issue.html_url || issue.url,
					days: diffDays,
					maxDays: maxDays,
					status: status,
					assignees: assignees
				});
			}
		}

		if (overdueList.length > 0) {
			await sendGroupedFeishuAlert(env.FEISHU_WEBHOOK, overdueList);
		}
	} catch (e: any) {
		console.error("Scheduled task error:", e.message);
	}
}

async function sendFeishuNotification(webhook: string, user: string, title: string, url: string) {
	const feishuBody = {
		msg_type: "interactive",
		card: {
			config: { wide_screen_mode: true },
			header: {
				template: "blue",
				title: { tag: "plain_text", content: "🔔 GitCode 新 Issue 通知" }
			},
			elements: [
				{
					tag: "div",
					text: {
						tag: "lark_md",
						content: `**操作人:** ${user}\n**标题:** ${title}`
					}
				},
				{ tag: "hr" },
				{
					tag: "action",
					actions: [
						{
							tag: "button",
							text: { tag: "plain_text", content: "查看详情" },
							type: "primary",
							url: url
						}
					]
				}
			]
		}
	};

	await fetch(webhook, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(feishuBody)
	});
}

async function replyToGitCodeIssue(path: string, iid: number, projectName: string, token: string) {
	const replyBody = `👋 您好，欢迎向 **${projectName}** 提交 Issue！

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

请确保 Issue 描述清晰，包含复现步骤和日志，这将帮助我们更快定位问题。谢谢！`;

	try {
		const [owner, repo] = path.split('/');
		const gitcodeApiUrl = `https://gitcode.com/api/v5/repos/${owner}/${repo}/issues/${iid}/comments`;

		const resp = await fetch(gitcodeApiUrl, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				"Authorization": `Bearer ${token}`
			},
			body: JSON.stringify({ body: replyBody })
		});

		console.log(`GitCode Reply Status: ${resp.status} - ${await resp.text()}`);
	} catch (error: any) {
		console.error("GitCode API error:", error.message);
	}
}

async function sendGroupedFeishuAlert(webhook: string, overdueList: OverdueItem[]) {
	// Sort by severity (ratio of days/maxDays)
	overdueList.sort((a, b) => (b.days / b.maxDays) - (a.days / a.maxDays));

	let contentMarkdown = "";
	overdueList.forEach((item, index) => {
		const assigneeNames = item.assignees.length > 0
			? item.assignees.map(u => u.name).join(', ')
			: "👥 待分配";

		contentMarkdown += `${index + 1}. **[${item.title}](${item.url})**\n`;
		contentMarkdown += `    状态: **${item.status}** (${item.days}/${item.maxDays}天) | 负责人: ${assigneeNames}\n\n`;
	});

	const feishuBody = {
		msg_type: "interactive",
		card: {
			header: {
				template: "red",
				title: { tag: "plain_text", content: "🚨 Issue 闭环提醒" }
			},
			elements: [
				{
					tag: "div",
					text: {
						tag: "lark_md",
						content: `根据仓库管理规则，以下 Issue 存在超时风险：\n\n${contentMarkdown}`
					}
				},
				{ tag: "hr" },
				{
					tag: "note",
					elements: [{
						tag: "plain_text",
						content: "💡 规则：Usage(2d), Bug(7d), Feature(30d)。请相关同学及时闭环。"
					}]
				}
			]
		}
	};

	await fetch(webhook, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(feishuBody)
	});
}
