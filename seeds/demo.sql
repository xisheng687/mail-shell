-- MailShell Local Demo Seed Data (reserved *.example.com domains, mock providers only)
-- Run locally via: npm run db:seed:local
-- Do NOT apply to production databases.

-- 1. Sites (all use mock provider & reserved example.com domains for open-source safety)
INSERT OR IGNORE INTO sites (
  id, slug, name, domain, from_email, from_name, provider_type, provider_config_json, api_key,
  default_timezone, quiet_hours_start, quiet_hours_end, marketing_postal_address,
  max_marketing_per_24h, max_marketing_per_7d, created_at
) VALUES
(
  'site_acme',
  'acme',
  'Acme SaaS',
  'acme.example.com',
  'hello@acme.example.com',
  'Acme SaaS',
  'mock',
  '{"simulateDelayMs":10,"replyTo":"support@acme.example.com"}',
  'ms_live_acme_demo_key_001',
  'Asia/Taipei',
  1320,
  480,
  '100 Demo Plaza, Suite 400, Taipei',
  2,
  5,
  '2026-04-01T08:00:00Z'
),
(
  'site_pulse',
  'pulse',
  'Pulse App',
  'pulse.example.com',
  'hello@pulse.example.com',
  'Pulse App',
  'mock',
  '{"simulateDelayMs":10,"replyTo":"billing@pulse.example.com"}',
  'ms_live_pulse_demo_key_002',
  'America/Los_Angeles',
  1320,
  480,
  '500 Market Ave, San Francisco, CA 94107, USA',
  0,
  0,
  '2026-04-02T09:30:00Z'
),
(
  'site_nova',
  'nova',
  'Nova Studio',
  'nova.example.com',
  'hello@nova.example.com',
  'Nova Studio',
  'mock',
  '{"simulateDelayMs":10}',
  'ms_live_nova_demo_key_003',
  'Asia/Tokyo',
  1320,
  480,
  '2-1 Example-cho, Shibuya-ku, Tokyo, Japan',
  0,
  0,
  '2026-04-03T11:15:00Z'
);

-- 2. Templates (8 HTML templates: transactional + marketing, multi-locale variants)
INSERT OR IGNORE INTO templates (
  id, site_id, key, name, subject, html_body, text_body, variables_json, variants_json,
  category, base_locale, status, updated_at, created_at
) VALUES
(
  'tpl_acme_welcome',
  'site_acme',
  'welcome',
  'Welcome to Acme SaaS',
  'Welcome to Acme SaaS, {{name}} — your workspace is ready',
  '<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#111827;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e5e7eb;"><tr><td style="padding:28px 32px;background:#111827;color:#ffffff;"><div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#93c5fd;">Acme SaaS</div><h1 style="margin:8px 0 0;font-size:22px;line-height:1.3;">Welcome aboard, {{name}}!</h1></td></tr><tr><td style="padding:28px 32px;font-size:15px;line-height:1.65;color:#374151;"><p style="margin:0 0 16px;">Your team workspace for <strong>{{workspace_name}}</strong> is live. Most teams ship their first workflow in under 10 minutes.</p><p style="margin:0 0 24px;">Jump right in while the momentum is fresh:</p><p style="margin:0 0 24px;"><a href="{{dashboard_url}}" style="display:inline-block;padding:12px 22px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Open Workspace →</a></p><p style="margin:0;font-size:13px;color:#6b7280;">Need help? Reply directly to this email anytime.</p></td></tr></table></body></html>',
  'Welcome to Acme SaaS, {{name}}!\n\nYour workspace for {{workspace_name}} is live. Open it here: {{dashboard_url}}',
  '["name","workspace_name","dashboard_url"]',
  '{"zh-TW":{"subject":"歡迎加入 Acme SaaS，{{name}} — 你的工作區已就緒","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:21px;\">歡迎加入，{{name}}！</h1><p style=\"margin:0 0 20px;color:#374151;line-height:1.65;\">你的 <strong>{{workspace_name}}</strong> 工作區已經開通，立即開始設定第一個流程。</p><a href=\"{{dashboard_url}}\" style=\"display:inline-block;padding:12px 22px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">開啟工作區 →</a></td></tr></table></body></html>","text_body":"歡迎加入 Acme SaaS，{{name}}！開啟 {{workspace_name}}：{{dashboard_url}}"},"zh-Hant-HK":{"subject":"歡迎加入 Acme SaaS，{{name}} — 你嘅工作區已經準備好","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:21px;\">歡迎加入，{{name}}！</h1><p style=\"margin:0 0 20px;color:#374151;line-height:1.65;\">你嘅 <strong>{{workspace_name}}</strong> 工作區已經開通，即刻開始使用。</p><a href=\"{{dashboard_url}}\" style=\"display:inline-block;padding:12px 22px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">即刻開始 →</a></td></tr></table></body></html>","text_body":"歡迎加入 Acme SaaS，{{name}}！即刻開始 {{workspace_name}}：{{dashboard_url}}"},"zh-Hans":{"subject":"欢迎加入 Acme SaaS，{{name}} — 你的工作区已就绪","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:21px;\">欢迎加入，{{name}}！</h1><p style=\"margin:0 0 20px;color:#374151;line-height:1.65;\">你的 <strong>{{workspace_name}}</strong> 工作区已经开通，立即开启第一个项目。</p><a href=\"{{dashboard_url}}\" style=\"display:inline-block;padding:12px 22px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">打开工作区 →</a></td></tr></table></body></html>","text_body":"欢迎加入 Acme SaaS，{{name}}！打开 {{workspace_name}}：{{dashboard_url}}"},"zh-Hans-MY":{"subject":"欢迎加入 Acme SaaS，{{name}} — 马来西亚团队工作区已开通","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:21px;\">欢迎加入，{{name}}！</h1><p style=\"margin:0 0 20px;color:#374151;line-height:1.65;\">你的 <strong>{{workspace_name}}</strong> 工作区已经开通，点击下方按钮立即开始。</p><a href=\"{{dashboard_url}}\" style=\"display:inline-block;padding:12px 22px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">立即开始 →</a></td></tr></table></body></html>","text_body":"欢迎加入 Acme SaaS，{{name}}！开始使用 {{workspace_name}}：{{dashboard_url}}"}}',
  'marketing',
  'en',
  'published',
  '2026-04-10T10:00:00Z',
  '2026-04-01T08:15:00Z'
),
(
  'tpl_acme_otp',
  'site_acme',
  'auth_otp',
  'Verification Code (OTP)',
  'Your Acme SaaS verification code is {{otp_code}}',
  '<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#111827;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e5e7eb;"><tr><td style="padding:28px 32px;"><div style="font-size:12px;font-weight:600;color:#2563eb;text-transform:uppercase;letter-spacing:0.06em;">Security Verification</div><h1 style="margin:8px 0 12px;font-size:20px;">Verify your sign-in, {{name}}</h1><p style="margin:0 0 18px;font-size:15px;color:#374151;line-height:1.6;">Enter this one-time code within 10 minutes to finish signing in:</p><div style="padding:14px 20px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-family:ui-monospace,SFMono-Regular,monospace;font-size:28px;font-weight:700;letter-spacing:0.18em;text-align:center;color:#0f172a;margin:0 0 18px;">{{otp_code}}</div><p style="margin:0;font-size:13px;color:#6b7280;">If you did not request this code, you can safely ignore this email.</p></td></tr></table></body></html>',
  'Your Acme SaaS verification code is {{otp_code}}. It expires in 10 minutes.',
  '["name","otp_code"]',
  '{"zh-TW":{"subject":"你的 Acme SaaS 驗證碼：{{otp_code}}","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;\"><table width=\"100%\" style=\"max-width:520px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:20px;\">登入安全驗證，{{name}}</h1><p style=\"margin:0 0 16px;color:#374151;\">請在 10 分鐘內輸入以下一次性驗證碼：</p><div style=\"padding:14px 20px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:0.18em;text-align:center;\">{{otp_code}}</div></td></tr></table></body></html>","text_body":"你的 Acme SaaS 驗證碼為 {{otp_code}}，10 分鐘內有效。"},"zh-Hans":{"subject":"你的 Acme SaaS 验证码：{{otp_code}}","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;\"><table width=\"100%\" style=\"max-width:520px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:20px;\">登录安全验证，{{name}}</h1><p style=\"margin:0 0 16px;color:#374151;\">请在 10 分钟内输入以下一次性验证码：</p><div style=\"padding:14px 20px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:0.18em;text-align:center;\">{{otp_code}}</div></td></tr></table></body></html>","text_body":"你的 Acme SaaS 验证码为 {{otp_code}}，10 分钟内有效。"}}',
  'transactional',
  'en',
  'published',
  '2026-04-20T09:00:00Z',
  '2026-04-20T09:00:00Z'
),
(
  'tpl_acme_day3',
  'site_acme',
  'day3_followup',
  'Day-3 Activation Check-in',
  'Quick check-in: how is {{workspace_name}} going, {{name}}?',
  '<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#111827;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e5e7eb;"><tr><td style="padding:28px 32px;"><div style="font-size:12px;font-weight:600;color:#2563eb;text-transform:uppercase;letter-spacing:0.06em;">Day 3 Check-in</div><h1 style="margin:8px 0 16px;font-size:21px;">Finish setting up {{workspace_name}}, {{name}}</h1><p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#374151;">You joined <strong>{{workspace_name}}</strong> three days ago. Teams that invite a collaborator in their first week activate 3.4x faster.</p><div style="background:#f8fafc;border-left:3px solid #2563eb;padding:14px 16px;margin:0 0 22px;font-size:14px;color:#334155;">Tip: Import a starter template to launch in under 2 minutes.</div><a href="{{setup_url}}" style="display:inline-block;padding:11px 20px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Continue Setup</a></td></tr></table></body></html>',
  'Hi {{name}}, quick Day-3 check-in on {{workspace_name}}. Continue setup here: {{setup_url}}',
  '["name","workspace_name","setup_url"]',
  '{"zh-TW":{"subject":"{{name}}，第 3 天使用提醒：建立你的第一個工作區","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:21px;\">第 3 天小提醒，{{name}}</h1><p style=\"margin:0 0 20px;color:#374151;line-height:1.65;\">你還沒完成 <strong>{{workspace_name}}</strong> 的初始化設定。建立第一個工作區只需 2 分鐘。</p><a href=\"{{setup_url}}\" style=\"display:inline-block;padding:11px 20px;background:#111827;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">立即完成設定</a></td></tr></table></body></html>","text_body":"{{name}}，第 3 天小提醒：立即完成 {{workspace_name}} 設定 {{setup_url}}"},"ja":{"subject":"{{name}}さん、3日目のオンボーディング確認","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:20px;\">3日目のチェックイン、{{name}}さん</h1><p style=\"margin:0 0 20px;color:#374151;line-height:1.65;\"><strong>{{workspace_name}}</strong> の初期設定を続けましょう。</p><a href=\"{{setup_url}}\" style=\"display:inline-block;padding:11px 20px;background:#111827;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">設定を続ける</a></td></tr></table></body></html>","text_body":"{{name}}さん、{{workspace_name}} の設定はこちら：{{setup_url}}"}}',
  'marketing',
  'en',
  'published',
  '2026-04-11T14:20:00Z',
  '2026-04-01T09:00:00Z'
),
(
  'tpl_acme_checkout',
  'site_acme',
  'checkout_reminder',
  'Checkout Reminder',
  'You left {{plan_name}} in your cart, {{name}}',
  '<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#111827;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e5e7eb;"><tr><td style="padding:28px 32px;"><span style="display:inline-block;padding:4px 10px;background:#fef3c7;color:#92400e;border-radius:999px;font-size:12px;font-weight:600;">Saved Cart</span><h1 style="margin:14px 0 12px;font-size:21px;">Still thinking about {{plan_name}}?</h1><p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#374151;">Hi {{name}}, we saved your checkout session for <strong>{{plan_name}}</strong> ({{amount}}). Everything is ready whenever you are.</p><p style="margin:0 0 24px;"><a href="{{checkout_url}}" style="display:inline-block;padding:12px 22px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Resume Checkout →</a></p><p style="margin:0;font-size:13px;color:#6b7280;">Includes 14-day no-questions-asked refund guarantee.</p></td></tr></table></body></html>',
  'Hi {{name}}, you left {{plan_name}} ({{amount}}) in your cart. Resume checkout: {{checkout_url}}',
  '["name","plan_name","amount","checkout_url"]',
  '{}',
  'marketing',
  'en',
  'published',
  '2026-04-12T08:45:00Z',
  '2026-04-02T10:00:00Z'
),
(
  'tpl_pulse_welcome',
  'site_pulse',
  'welcome',
  'Pulse App Welcome',
  'Welcome to Pulse App, {{name}}',
  '<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#fafaf9;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#1c1917;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e7e5e4;"><tr><td style="padding:30px 32px;"><div style="font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#78716c;">Pulse App</div><h1 style="margin:10px 0 14px;font-size:22px;">Good to have you here, {{name}}.</h1><p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#44403c;">Your seat on the <strong>{{tier}}</strong> plan is active. Connect your first project to unlock automated exports.</p><a href="{{app_url}}" style="display:inline-block;padding:11px 22px;background:#1c1917;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Open Pulse</a></td></tr></table></body></html>',
  'Welcome to Pulse App, {{name}}. Your {{tier}} plan is active. Open Pulse: {{app_url}}',
  '["name","tier","app_url"]',
  '{}',
  'marketing',
  'en',
  'published',
  '2026-04-08T16:00:00Z',
  '2026-04-02T10:30:00Z'
),
(
  'tpl_pulse_payment_failed',
  'site_pulse',
  'payment_failed',
  'Payment Failed Notice',
  'Action required: payment failed for {{invoice_id}}',
  '<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#fef2f2;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#111827;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #fecaca;"><tr><td style="padding:28px 32px;"><span style="display:inline-block;padding:4px 10px;background:#fee2e2;color:#b91c1c;border-radius:999px;font-size:12px;font-weight:600;">Billing Alert</span><h1 style="margin:14px 0 12px;font-size:21px;">We could not process your payment</h1><p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#374151;">Hi {{name}}, our charge of <strong>{{amount}}</strong> for invoice <code>{{invoice_id}}</code> was declined. Please update your card within 5 days to avoid pausing your workspace.</p><p style="margin:0 0 22px;"><a href="{{billing_url}}" style="display:inline-block;padding:12px 22px;background:#dc2626;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Update Payment Method</a></p><p style="margin:0;font-size:13px;color:#6b7280;">We will automatically retry in 48 hours once updated.</p></td></tr></table></body></html>',
  'Hi {{name}}, your payment of {{amount}} for invoice {{invoice_id}} failed. Update your card here: {{billing_url}}',
  '["name","amount","invoice_id","billing_url"]',
  '{"en":{"subject":"Action required: payment failed for {{invoice_id}}","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#fef2f2;font-family:-apple-system,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #fecaca;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 12px;font-size:21px;\">Payment failed for {{invoice_id}}</h1><p style=\"margin:0 0 20px;color:#374151;\">Hi {{name}}, please update your billing method for {{amount}}.</p><a href=\"{{billing_url}}\" style=\"display:inline-block;padding:12px 22px;background:#dc2626;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">Update Billing</a></td></tr></table></body></html>","text_body":"Hi {{name}}, payment of {{amount}} failed for {{invoice_id}}. Update here: {{billing_url}}"}}',
  'transactional',
  'en',
  'published',
  '2026-04-14T09:10:00Z',
  '2026-04-02T11:00:00Z'
),
(
  'tpl_pulse_invoice',
  'site_pulse',
  'order_invoice',
  'Order Receipt & Invoice',
  'Receipt #{{invoice_id}} — {{formatMoney amount_minor currency}}',
  '<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#111827;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;border:1px solid #e5e7eb;"><tr><td style="padding:28px 32px;"><div style="font-size:12px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;">Pulse App Billing</div><h1 style="margin:8px 0 6px;font-size:21px;">Payment Receipt #{{invoice_id}}</h1><p style="margin:0 0 18px;font-size:15px;color:#374151;">Thank you, {{name}}. Total paid: <strong>{{formatMoney amount_minor currency}}</strong>.</p>{{#if billing_address}}<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin:0 0 18px;font-size:13px;color:#475569;"><strong>Billing Address:</strong> {{billing_address}}</div>{{/if}}<table width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;margin:0 0 20px;">{{#each items}}<tr><td style="padding:10px 0;border-bottom:1px solid #f1f5f9;font-size:14px;color:#1f2937;">{{this.name}} × {{this.qty}}</td><td style="padding:10px 0;border-bottom:1px solid #f1f5f9;font-size:14px;text-align:right;font-weight:600;">{{this.amount_display}}</td></tr>{{/each}}</table><a href="{{invoice_url}}" style="display:inline-block;padding:11px 20px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">Download PDF Invoice</a></td></tr></table></body></html>',
  'Receipt #{{invoice_id}} for {{name}}: {{formatMoney amount_minor currency}}. Download invoice: {{invoice_url}}',
  '["name","invoice_id","amount_minor","currency","billing_address","items","invoice_url"]',
  '{"zh-Hans":{"subject":"收据 #{{invoice_id}} — {{formatMoney amount_minor currency}}","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f8fafc;font-family:-apple-system,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 10px;font-size:21px;\">付款收据 #{{invoice_id}}</h1><p style=\"margin:0 0 16px;color:#374151;\">{{name}}，感谢你的订阅。实付金额：<strong>{{formatMoney amount_minor currency}}</strong>。</p>{{#if billing_address}}<p style=\"font-size:13px;color:#475569;\">账单地址：{{billing_address}}</p>{{/if}}<ul>{{#each items}}<li>{{this.name}} × {{this.qty}} — {{this.amount_display}}</li>{{/each}}</ul><a href=\"{{invoice_url}}\" style=\"display:inline-block;padding:11px 20px;background:#111827;color:#fff;text-decoration:none;border-radius:8px;\">下载 PDF 发票</a></td></tr></table></body></html>","text_body":"收据 #{{invoice_id}}：{{formatMoney amount_minor currency}}，下载：{{invoice_url}}"},"zh-Hant-HK":{"subject":"收據 #{{invoice_id}} — {{formatMoney amount_minor currency}}","html_body":"<!DOCTYPE html><html><body style=\"margin:0;padding:32px 16px;background:#f8fafc;font-family:-apple-system,sans-serif;\"><table width=\"100%\" style=\"max-width:560px;margin:0 auto;background:#fff;border-radius:14px;border:1px solid #e5e7eb;\"><tr><td style=\"padding:28px 32px;\"><h1 style=\"margin:0 0 10px;font-size:21px;\">付款收據 #{{invoice_id}}</h1><p style=\"margin:0 0 16px;color:#374151;\">{{name}}，多謝你嘅訂閱。實付金額：<strong>{{formatMoney amount_minor currency}}</strong>。</p>{{#if billing_address}}<p style=\"font-size:13px;color:#475569;\">賬單地址：{{billing_address}}</p>{{/if}}<a href=\"{{invoice_url}}\" style=\"display:inline-block;padding:11px 20px;background:#111827;color:#fff;text-decoration:none;border-radius:8px;\">下載 PDF 發票</a></td></tr></table></body></html>","text_body":"收據 #{{invoice_id}}：{{formatMoney amount_minor currency}}，下載：{{invoice_url}}"}}',
  'transactional',
  'en',
  'published',
  '2026-04-20T09:15:00Z',
  '2026-04-20T09:15:00Z'
),
(
  'tpl_nova_day3',
  'site_nova',
  'day3_followup',
  'Nova Studio Day-3 Deep Dive',
  '{{name}}, finish onboarding your {{plan_tier}} workspace',
  '<!DOCTYPE html><html><body style="margin:0;padding:32px 16px;background:#f5f3ff;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#1f2937;"><table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #ddd6fe;"><tr><td style="padding:28px 32px;"><div style="font-size:12px;font-weight:700;color:#7c3aed;letter-spacing:0.08em;text-transform:uppercase;">Nova Studio</div><h1 style="margin:10px 0 14px;font-size:21px;">Your {{plan_tier}} workspace has 2 quick wins waiting</h1><p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#4b5563;">Hi {{name}}, three days ago you invited your team on <strong>{{plan_tier}}</strong>. Connect your API key to automate daily reports.</p><a href="{{report_url}}" style="display:inline-block;padding:12px 22px;background:#7c3aed;color:#ffffff;text-decoration:none;border-radius:10px;font-weight:600;">Open Dashboard →</a></td></tr></table></body></html>',
  'Hi {{name}}, finish onboarding your {{plan_tier}} workspace: {{report_url}}',
  '["name","plan_tier","report_url"]',
  '{}',
  'marketing',
  'en',
  'draft',
  '2026-04-15T12:00:00Z',
  '2026-04-03T11:30:00Z'
);

-- 3. Automation Rules (5 rules with V1.1 conditions + V1.2 data hook)
INSERT OR IGNORE INTO rules (
  id, site_id, name, trigger_event, template_id, delay_minutes, cancel_on_event, conditions_json, use_data_hook, enabled, created_at, updated_at
) VALUES
(
  'rule_acme_welcome', 'site_acme', 'Instant Welcome Email', 'user.signup', 'tpl_acme_welcome',
  0, NULL, '[]', 0, 1, '2026-04-01T08:30:00Z', '2026-04-10T10:05:00Z'
),
(
  'rule_acme_day3', 'site_acme', 'Day-3 Activation Follow-up', 'user.signup', 'tpl_acme_day3',
  4320, 'workspace.created', '[{"field":"country","op":"in","value":["TW","HK"]},{"field":"has_workspace","op":"eq","value":"false"}]',
  1, 1, '2026-04-01T09:15:00Z', '2026-04-11T14:25:00Z'
),
(
  'rule_acme_checkout', 'site_acme', 'Abandoned Checkout 1h Reminder', 'checkout.started', 'tpl_acme_checkout',
  60, 'checkout.completed', '[{"field":"plan_name","op":"neq","value":"Free"}]',
  1, 1, '2026-04-02T10:15:00Z', '2026-04-12T08:50:00Z'
),
(
  'rule_pulse_payment', 'site_pulse', 'Immediate Payment Failed Alert', 'payment.failed', 'tpl_pulse_payment_failed',
  0, 'payment.succeeded', '[{"field":"country","op":"eq","value":"US"}]',
  0, 1, '2026-04-02T11:15:00Z', '2026-04-14T09:15:00Z'
),
(
  'rule_nova_day3', 'site_nova', 'Team Invite Day-3 Follow-up', 'team.invited', 'tpl_nova_day3',
  4320, 'onboarding_completed', '[]',
  0, 0, '2026-04-03T11:45:00Z', '2026-04-15T12:05:00Z'
);

-- 4. Inbound Events
INSERT OR IGNORE INTO inbound_events (
  id, site_id, event_name, recipient_email, vars_json, created_at
) VALUES
('evt_001', 'site_acme', 'user.signup', 'alice@example.com', '{"name":"Alice Chen","workspace_name":"Growth Team","dashboard_url":"https://acme.example.com/app/growth"}', '2026-04-16T08:00:00Z'),
('evt_002', 'site_acme', 'checkout.started', 'bob@example.com', '{"name":"Bob Lin","plan_name":"Pro Annual","amount":"$199","checkout_url":"https://acme.example.com/checkout/ch_982"}', '2026-04-17T10:20:00Z'),
('evt_003', 'site_acme', 'checkout.completed', 'bob@example.com', '{"name":"Bob Lin","plan_name":"Pro Annual"}', '2026-04-17T10:42:00Z'),
('evt_004', 'site_pulse', 'payment.failed', 'claire@example.com', '{"name":"Claire Wu","amount":"$49.00","invoice_id":"INV-2026-0418","billing_url":"https://pulse.example.com/billing"}', '2026-04-18T06:15:00Z'),
('evt_005', 'site_acme', 'checkout.started', 'david@example.com', '{"name":"David Park","plan_name":"Team Pass","amount":"$499","checkout_url":"https://acme.example.com/checkout/ch_991"}', '2026-04-19T14:00:00Z');

-- 5. Scheduled Jobs
INSERT OR IGNORE INTO scheduled_jobs (
  id, site_id, rule_id, template_id, recipient_email, vars_json, status, run_at, sent_at, error_message, country, locale, category, created_at
) VALUES
('job_001', 'site_acme', 'rule_acme_welcome', 'tpl_acme_welcome', 'alice@example.com', '{"name":"Alice Chen","workspace_name":"Growth Team","dashboard_url":"https://acme.example.com/app/growth"}', 'sent', '2026-04-16T08:00:00Z', '2026-04-16T08:00:04Z', NULL, 'TW', 'zh-TW', 'marketing', '2026-04-16T08:00:00Z'),
('job_002', 'site_acme', 'rule_acme_day3', 'tpl_acme_day3', 'alice@example.com', '{"name":"Alice Chen","workspace_name":"Growth Team","setup_url":"https://acme.example.com/app/setup"}', 'sent', '2026-04-19T08:00:00Z', '2026-04-19T08:01:12Z', NULL, 'TW', 'zh-TW', 'marketing', '2026-04-16T08:00:00Z'),
('job_003', 'site_acme', 'rule_acme_checkout', 'tpl_acme_checkout', 'bob@example.com', '{"name":"Bob Lin","plan_name":"Pro Annual","amount":"$199","checkout_url":"https://acme.example.com/checkout/ch_982"}', 'cancelled', '2026-04-17T11:20:00Z', NULL, 'Cancelled by event: checkout.completed', 'HK', 'zh-Hant-HK', 'marketing', '2026-04-17T10:20:00Z'),
('job_004', 'site_pulse', 'rule_pulse_payment', 'tpl_pulse_payment_failed', 'claire@example.com', '{"name":"Claire Wu","amount":"$49.00","invoice_id":"INV-2026-0418","billing_url":"https://pulse.example.com/billing"}', 'sent', '2026-04-18T06:15:00Z', '2026-04-18T06:15:03Z', NULL, 'US', 'en', 'transactional', '2026-04-18T06:15:00Z'),
('job_005', 'site_acme', 'rule_acme_checkout', 'tpl_acme_checkout', 'david@example.com', '{"name":"David Park","plan_name":"Team Pass","amount":"$499","checkout_url":"https://acme.example.com/checkout/ch_991"}', 'pending', '2026-04-25T15:00:00Z', NULL, NULL, 'JP', 'ja', 'marketing', '2026-04-19T14:00:00Z'),
('job_006', 'site_pulse', 'rule_pulse_payment', 'tpl_pulse_payment_failed', 'bounced@example.invalid', '{"name":"Sam Taylor","amount":"$49.00","invoice_id":"INV-2026-0419","billing_url":"https://pulse.example.com/billing"}', 'failed', '2026-04-18T12:00:00Z', NULL, 'Resend API 422: recipient domain rejected', 'US', 'en', 'transactional', '2026-04-18T12:00:00Z');

-- 6. Send Logs (multi-country + category + matched_locale + failure error_message)
INSERT OR IGNORE INTO send_logs (
  id, site_id, job_id, template_id, recipient_email, subject, provider_type, status,
  open_count, click_count, first_opened_at, last_opened_at, country, locale, matched_locale, category, error_message, created_at
) VALUES
('log_001', 'site_acme', 'job_001', 'tpl_acme_welcome', 'alice@example.com', 'Welcome to Acme SaaS, Alice Chen — your workspace is ready', 'mock', 'sent', 3, 2, '2026-04-16T08:12:30Z', '2026-04-17T09:40:10Z', 'TW', 'zh-TW', 'zh-TW', 'marketing', NULL, '2026-04-16T08:00:04Z'),
('log_002', 'site_acme', 'job_002', 'tpl_acme_day3', 'alice@example.com', 'Quick check-in: how is Growth Team going, Alice Chen?', 'mock', 'sent', 1, 1, '2026-04-19T08:25:00Z', '2026-04-19T08:25:00Z', 'TW', 'zh-TW', 'zh-TW', 'marketing', NULL, '2026-04-19T08:01:12Z'),
('log_003', 'site_pulse', 'job_004', 'tpl_pulse_payment_failed', 'claire@example.com', 'Action required: payment failed for INV-2026-0418', 'mock', 'sent', 2, 1, '2026-04-18T06:19:45Z', '2026-04-18T07:02:11Z', 'US', 'en', 'en', 'transactional', NULL, '2026-04-18T06:15:03Z'),
('log_004', 'site_pulse', 'job_006', 'tpl_pulse_payment_failed', 'bounced@example.invalid', 'Action required: payment failed for INV-2026-0419', 'mock', 'failed', 0, 0, NULL, NULL, 'US', 'en', 'en', 'transactional', 'Resend API 422: recipient domain rejected', '2026-04-18T12:00:05Z'),
('log_005', 'site_nova', NULL, 'tpl_nova_day3', 'maya@example.com', 'Maya, finish onboarding your Pro workspace', 'mock', 'sent', 1, 0, '2026-04-19T11:05:00Z', '2026-04-19T11:05:00Z', 'JP', 'ja', 'en', 'marketing', NULL, '2026-04-19T10:30:00Z'),
('log_006', 'site_acme', NULL, 'tpl_acme_welcome', 'mei.wong@example.com', '歡迎加入 Acme SaaS，Mei Wong — 你嘅工作區已經準備好', 'mock', 'sent', 2, 1, '2026-04-19T09:10:00Z', '2026-04-19T14:22:00Z', 'HK', 'zh-Hant-HK', 'zh-Hant-HK', 'marketing', NULL, '2026-04-19T09:00:00Z'),
('log_007', 'site_acme', NULL, 'tpl_acme_checkout', 'kenji.sato@example.com', 'You left Pro Annual in your cart, Kenji', 'mock', 'sent', 1, 1, '2026-04-20T02:15:00Z', '2026-04-20T02:15:00Z', 'JP', 'ja', 'en', 'marketing', NULL, '2026-04-20T01:45:00Z'),
('log_008', 'site_pulse', NULL, 'tpl_pulse_welcome', 'emma.reed@example.com', 'Welcome to Pulse App, Emma Reed', 'mock', 'sent', 3, 2, '2026-04-20T15:00:00Z', '2026-04-21T08:30:00Z', 'US', 'en', 'en', 'marketing', NULL, '2026-04-20T14:30:00Z'),
('log_009', 'site_acme', NULL, 'tpl_acme_day3', 'bo.chen@example.com', 'Bo Chen，第 3 天使用提醒：建立你的第一個工作區', 'mock', 'failed', 0, 0, NULL, NULL, 'TW', 'zh-TW', 'zh-TW', 'marketing', 'Cloudflare Email Sending 429: temporary rate limit exceeded', '2026-04-21T03:00:00Z');

-- 7. Tracking Events
INSERT OR IGNORE INTO tracking_events (
  id, log_id, event_type, target_url, user_agent, created_at
) VALUES
('trk_001', 'log_001', 'open', NULL, 'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/605.1.15', '2026-04-16T08:12:30Z'),
('trk_002', 'log_001', 'click', 'https://acme.example.com/app/growth', 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/135.0', '2026-04-16T08:13:02Z'),
('trk_003', 'log_001', 'open', NULL, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3)', '2026-04-17T09:40:10Z'),
('trk_004', 'log_002', 'open', NULL, 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/135.0', '2026-04-19T08:25:00Z'),
('trk_005', 'log_002', 'click', 'https://acme.example.com/app/setup', 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/135.0', '2026-04-19T08:25:41Z'),
('trk_006', 'log_003', 'open', NULL, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/134.0', '2026-04-18T06:19:45Z'),
('trk_007', 'log_003', 'click', 'https://pulse.example.com/billing', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edge/134.0', '2026-04-18T06:20:10Z'),
('trk_008', 'log_005', 'open', NULL, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_3)', '2026-04-19T11:05:00Z');

-- 8. Contacts (12 demo contacts with decoupled country, locale, currency, timezone, traits)
INSERT OR IGNORE INTO contacts (
  id, site_id, email, name, country, locale, currency, timezone, traits_json, unsubscribed, marketing_eligible,
  last_opened_at, last_clicked_at, open_count_30d, last_event, last_event_at, created_at, updated_at
) VALUES
('ct_001', 'site_acme', 'alice@example.com', 'Alice Chen', 'TW', 'zh-TW', 'TWD', 'Asia/Taipei', '{"has_team_members":true,"has_workspace":false,"onboarding_completed":false,"plan":"trial"}', 0, 1, '2026-04-19T08:25:00Z', '2026-04-19T08:25:41Z', 4, 'user.signup', '2026-04-16T08:00:00Z', '2026-04-16T08:00:00Z', '2026-04-19T08:25:00Z'),
('ct_002', 'site_acme', 'bob@example.com', 'Bob Lin', 'HK', 'zh-Hant-HK', 'HKD', 'Asia/Hong_Kong', '{"has_team_members":true,"has_workspace":true,"onboarding_completed":true,"plan":"pro_annual"}', 0, 1, NULL, NULL, 0, 'checkout.completed', '2026-04-17T10:42:00Z', '2026-04-15T09:00:00Z', '2026-04-17T10:42:00Z'),
('ct_003', 'site_acme', 'mei.wong@example.com', 'Mei Wong', 'HK', 'zh-Hant-HK', 'HKD', 'Asia/Hong_Kong', '{"has_team_members":true,"has_workspace":false,"onboarding_completed":false,"plan":"trial"}', 0, 1, '2026-04-19T14:22:00Z', NULL, 2, 'user.signup', '2026-04-19T09:00:00Z', '2026-04-19T09:00:00Z', '2026-04-19T09:10:00Z'),
('ct_004', 'site_acme', 'david@example.com', 'David Park', 'JP', 'ja', 'JPY', 'Asia/Tokyo', '{"has_team_members":false,"has_workspace":false,"plan":"trial"}', 0, 1, NULL, NULL, 0, 'checkout.started', '2026-04-19T14:00:00Z', '2026-04-18T11:00:00Z', '2026-04-19T14:00:00Z'),
('ct_005', 'site_acme', 'kenji.sato@example.com', 'Kenji Sato', 'JP', 'ja', 'JPY', 'Asia/Tokyo', '{"has_team_members":true,"has_workspace":true,"plan":"pro_monthly"}', 0, 1, NULL, NULL, 0, 'checkout.started', '2026-04-20T01:45:00Z', '2026-04-14T04:00:00Z', '2026-04-20T02:15:00Z'),
('ct_006', 'site_acme', 'bo.chen@example.com', 'Bo Chen', 'TW', 'zh-TW', 'TWD', 'Asia/Taipei', '{"has_team_members":false,"has_workspace":false,"plan":"trial"}', 1, 0, NULL, NULL, 0, 'user.unsubscribed', '2026-04-21T03:30:00Z', '2026-04-18T03:00:00Z', '2026-04-21T03:30:00Z'),
('ct_007', 'site_pulse', 'claire@example.com', 'Claire Wu', 'US', 'en', 'USD', 'America/Los_Angeles', '{"tier":"Pro","projects_count":4,"billing_status":"past_due"}', 0, 1, '2026-04-18T07:02:11Z', '2026-04-18T06:20:10Z', 2, 'payment.failed', '2026-04-18T06:15:00Z', '2026-03-10T16:00:00Z', '2026-04-18T06:15:00Z'),
('ct_008', 'site_pulse', 'emma.reed@example.com', 'Emma Reed', 'US', 'en', 'USD', 'America/New_York', '{"tier":"Starter","projects_count":1,"billing_status":"active"}', 0, 1, '2026-04-21T08:30:00Z', NULL, 3, 'user.signup', '2026-04-20T14:30:00Z', '2026-04-20T14:30:00Z', '2026-04-20T15:00:00Z'),
('ct_009', 'site_nova', 'maya@example.com', 'Maya Tanaka', 'JP', 'ja', 'JPY', 'Asia/Tokyo', '{"plan_tier":"Pro","onboarding_completed":false}', 0, 1, NULL, NULL, 0, 'team.invited', '2026-04-19T10:30:00Z', '2026-04-19T10:30:00Z', '2026-04-19T11:05:00Z'),
('ct_010', 'site_nova', 'lucas.h@example.com', 'Lucas Ho', 'TW', 'zh-TW', 'TWD', 'Asia/Taipei', '{"plan_tier":"Team","onboarding_completed":true}', 0, 1, NULL, NULL, 0, 'onboarding_completed', '2026-04-20T12:00:00Z', '2026-04-17T08:00:00Z', '2026-04-20T12:00:00Z'),
('ct_011', 'site_acme', 'us.chinese@example.com', 'Grace Liu', 'US', 'zh-Hans', 'USD', 'America/Los_Angeles', '{"has_team_members":true,"has_workspace":false,"plan":"pro_annual"}', 0, 1, NULL, NULL, 0, 'user.signup', '2026-04-21T18:00:00Z', '2026-04-21T18:00:00Z', '2026-04-21T18:00:00Z'),
('ct_012', 'site_acme', 'my.chinese@example.com', 'Wei Jian Tan', 'MY', 'zh-Hans-MY', 'MYR', 'Asia/Kuala_Lumpur', '{"has_team_members":true,"has_workspace":true,"plan":"trial"}', 0, 1, NULL, NULL, 0, 'user.signup', '2026-04-21T09:30:00Z', '2026-04-21T09:30:00Z', '2026-04-21T09:30:00Z');

-- 9. Year-Ahead Scheduled Campaigns (Q1-Q4 2027 + 1 completed)
INSERT OR IGNORE INTO campaigns (
  id, site_id, name, template_id, target_country, target_locale, target_filter_json,
  scheduled_at, status, total_recipients, sent_count, created_at, updated_at
) VALUES
('cmp_001', 'site_acme', '2027 Q1 Product Launch Kickoff (TW)', 'tpl_acme_welcome', 'TW', 'zh-TW', '[{"field":"plan","op":"eq","value":"trial"}]', '2027-02-10T01:00:00Z', 'scheduled', 128, 0, '2026-04-20T08:00:00Z', '2026-04-20T08:00:00Z'),
('cmp_002', 'site_acme', '2027 Q2 Workspace Setup Spotlight (HK)', 'tpl_acme_day3', 'HK', 'zh-Hant-HK', '[{"field":"has_workspace","op":"eq","value":"false"}]', '2027-04-22T01:30:00Z', 'scheduled', 84, 0, '2026-04-20T08:15:00Z', '2026-04-20T08:15:00Z'),
('cmp_003', 'site_pulse', '2027 Mid-Year Renewal Reminder (US)', 'tpl_pulse_welcome', 'US', 'en', '[{"field":"billing_status","op":"eq","value":"active"}]', '2027-06-15T14:00:00Z', 'scheduled', 310, 0, '2026-04-20T08:30:00Z', '2026-04-20T08:30:00Z'),
('cmp_004', 'site_acme', '2027 Annual Plan Upgrade Offer (All)', 'tpl_acme_checkout', NULL, NULL, '[{"field":"has_team_members","op":"eq","value":"true"}]', '2027-08-25T01:00:00Z', 'scheduled', 540, 0, '2026-04-20T08:45:00Z', '2026-04-20T08:45:00Z'),
('cmp_005', 'site_nova', '2027 Year-End Team Digest (JP)', 'tpl_nova_day3', 'JP', 'ja', '[]', '2027-11-28T02:00:00Z', 'scheduled', 215, 0, '2026-04-20T09:00:00Z', '2026-04-20T09:00:00Z'),
('cmp_006', 'site_acme', '2026 Q1 Early-Bird Cohort Welcome', 'tpl_acme_welcome', 'TW', 'zh-TW', '[]', '2026-04-10T01:00:00Z', 'sent', 62, 62, '2026-04-05T06:00:00Z', '2026-04-10T01:05:00Z');

-- 10. V1.3 Demo Segments, Tags, Event Stats & Suppressions
INSERT OR IGNORE INTO segments (
  id, site_id, key, name, description, type, definition_json, cached_count, cached_at, created_at, updated_at
) VALUES
(
  'seg_acme_tw_hk_no_workspace',
  'site_acme',
  'tw_hk_no_workspace',
  'TW/HK 未创建工作区',
  'Contacts in TW & HK who have not created a workspace yet',
  'dynamic',
  '{"logic":"and","conditions":[{"kind":"attr","field":"country","op":"in","value":["TW","HK"]},{"kind":"trait","field":"has_workspace","op":"eq","value":false}]}',
  3,
  '2026-04-21T10:00:00Z',
  '2026-04-21T10:00:00Z',
  '2026-04-21T10:00:00Z'
),
(
  'seg_acme_power_users_7d',
  'site_acme',
  'power_users_7d',
  '近 7 天深度活跃用户',
  'Contacts who triggered feature.used >= 3 times in the last 7 days',
  'dynamic',
  '{"logic":"and","conditions":[{"kind":"event","field":"feature.used","op":"count_gte","value":3,"window_days":7}]}',
  2,
  '2026-04-21T10:00:00Z',
  '2026-04-21T10:00:00Z',
  '2026-04-21T10:00:00Z'
),
(
  'seg_acme_new_signups_7d',
  'site_acme',
  'new_signups_7d',
  '新注册用户 (7天内)',
  'Recently registered users within the last 7 days',
  'dynamic',
  '{"logic":"and","conditions":[{"kind":"attr","field":"created_at","op":"within_days","value":7}]}',
  4,
  '2026-04-21T10:00:00Z',
  '2026-04-21T10:00:00Z',
  '2026-04-21T10:00:00Z'
),
(
  'seg_acme_vip_static',
  'site_acme',
  'vip_static_tag',
  'VIP 种子用户名单',
  'Static cohort tagged as vip for early-access announcements',
  'static',
  '{"logic":"and","conditions":[{"kind":"tag","field":"tag","op":"eq","value":"vip"}]}',
  2,
  '2026-04-21T10:00:00Z',
  '2026-04-21T10:00:00Z',
  '2026-04-21T10:00:00Z'
);

INSERT OR IGNORE INTO contact_tags (site_id, contact_id, tag, created_at) VALUES
('site_acme', 'ct_001', 'vip', '2026-04-20T08:00:00Z'),
('site_acme', 'ct_002', 'vip', '2026-04-20T08:00:00Z'),
('site_acme', 'ct_002', 'annual', '2026-04-20T08:00:00Z'),
('site_acme', 'ct_011', 'beta', '2026-04-21T18:00:00Z'),
('site_acme', 'ct_012', 'beta', '2026-04-21T09:30:00Z');

INSERT OR IGNORE INTO contact_event_stats (
  site_id, recipient_email, event_name, total_count, first_seen_at, last_seen_at
) VALUES
('site_acme', 'alice@example.com', 'user.signup', 1, '2026-04-16T08:00:00Z', '2026-04-16T08:00:00Z'),
('site_acme', 'alice@example.com', 'feature.used', 5, '2026-04-17T08:00:00Z', '2026-04-21T08:00:00Z'),
('site_acme', 'bob@example.com', 'checkout.started', 1, '2026-04-17T10:20:00Z', '2026-04-17T10:20:00Z'),
('site_acme', 'bob@example.com', 'checkout.completed', 1, '2026-04-17T10:42:00Z', '2026-04-17T10:42:00Z'),
('site_acme', 'bob@example.com', 'feature.used', 4, '2026-04-18T09:00:00Z', '2026-04-21T09:00:00Z'),
('site_pulse', 'claire@example.com', 'payment.failed', 1, '2026-04-18T06:15:00Z', '2026-04-18T06:15:00Z'),
('site_acme', 'david@example.com', 'checkout.started', 1, '2026-04-19T14:00:00Z', '2026-04-19T14:00:00Z');

INSERT OR IGNORE INTO suppressions (
  id, site_id, email, reason, source, note, created_at
) VALUES
('sup_001', 'site_pulse', 'bounced@example.invalid', 'hard_bounce', 'provider_webhook', '550 5.1.1 recipient domain rejected', '2026-04-18T12:00:05Z'),
('sup_002', 'site_acme', 'complaint.demo@example.com', 'complaint', 'feedback_loop', 'Recipient marked demo campaign as spam', '2026-04-20T06:30:00Z');
