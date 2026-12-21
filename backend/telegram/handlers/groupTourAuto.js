const { inspectRequest, todayAt } = require('../../ai/groupTourText');
const { reviewQuestion } = require('../../ai/groupQuestionReview');
const { outcome } = require('../../services/telegramGroupIncoming');
const { words, summary, clarification, find, cards } = require('../../ai/groupTourView');
const { createTourInbox } = require('../../ai/groupTourInbox');
const { createAutoReplyLog } = require('../../services/telegramAutoReplyLog');

const extra = (inline_keyboard) => ({ disable_web_page_preview: true, reply_markup: { inline_keyboard } });
const button = (text, verb, token) => ({ text, callback_data: 'tour:' + verb + ':' + token });
const stopRow = (w, token) => [[button(w.stop, 'off', token)]];
function createTourAuto({ pool, store, search, now = Date.now, inbox = createTourInbox(pool) }) {
  const log = createAutoReplyLog(pool);
  const logFailure = () => console.warn('[group-tour] auto-reply journal unavailable');
  const today = () => todayAt(now());
  const active = (group) => store.autoEnabled(group);
  const matches = (q) => find(q, search, today());
  async function group(ctx) {
    const msg = ctx.message,
      text = msg?.text || msg?.caption;
    if (
      !text ||
      text.trimStart().startsWith('/') ||
      !ctx.from ||
      ctx.from.is_bot ||
      msg.sender_chat || msg.via_bot || msg.is_automatic_forward
    )
      return false;
    const group = ctx.chat.id,
      owner = ctx.from.id,
      thread = msg.is_topic_message ? msg.message_thread_id : 0;
    const reply = msg.reply_to_message;
    const forwarded = msg.forward_origin || msg.forward_from || msg.forward_date;
    let prev;
    if (!forwarded && reply?.from?.id === ctx.botInfo?.id && reply?.message_id) {
      prev = await inbox.previous(group, thread, reply.message_id);
    }
    const otherAuthor = prev && String(prev.owner_id) !== String(owner);
    // Only the original text parser can trigger a reply. Captions are review-only.
    let parsed = msg.text && inspectRequest(text, today(), otherAuthor ? undefined : prev?.query);
    if (!parsed && prev?.query && prev.query.destination == null && !otherAuthor &&
        msg.text && /^[\p{L}][\p{L} -]{1,50}$/u.test(text.trim())) {
      parsed = { query: prev.query };
    }
    // An addressed reply without an active tour conversation goes to the
    // regular assistant. Do not mark it missed before it handles the question.
    if (!parsed && !prev && reply?.from?.id && reply.from.id === ctx.botInfo?.id) return false;
    const decision = parsed || reviewQuestion(text);
    if (!decision) return !!prev;
    if (!(await active(group))) {
      outcome(ctx, 'auto_off');
      return !!prev;
    }
    const { query } = decision;
    const context = {
      group, title: ctx.chat.title, message: msg.message_id, parent: prev && reply.message_id,
      language: query?.lang || decision.lang, question: text,
    };
    async function skip(reason) {
      outcome(ctx, reason, reason === 'inbox_error' ? 'error' : 'skipped', context.language);
      await log.skipped(context, reason).catch(logFailure);
      return true;
    }
    if (!parsed) return skip(decision.reason);
    if (forwarded) return skip('forwarded');
    if (otherAuthor) return skip('other_author');
    if (!query) return skip(decision.reason);
    let claim;
    try {
      claim = await inbox.claim({ group, owner, thread, message: msg.message_id, query, follow: !!prev });
    } catch {
      return skip('inbox_error');
    }
    if (claim?.reason) return skip(claim.reason);
    const token = claim?.token;
    if (!token) {
      outcome(ctx, 'duplicate');
      return true;
    }
    const w = words(query.lang),
      ask = clarification(query);
    const opts = {
      reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: false },
      ...(thread ? { message_thread_id: thread } : {}),
    };
    let view, kind = 'clarification', result = [];
    if (ask) {
      const greet = !prev && /сс?ал[ао]м|s[as]sal[ao]m|assal[oa]m/i.test(text) ? w.hello + '\n' : '';
      view = { text: [greet + summary(query), ask].filter(Boolean).join('\n'), buttons: [] };
    } else {
      try {
        if (!(await store.reserve(group))) return skip('daily_limit');
        result = await matches(query);
        kind = result.length ? 'matches' : 'empty';
        view = result.length
          ? cards(query, result)
          : {
              text: [summary(query), w.none, w.ask].join('\n'),
              buttons: [
                [
                  {
                    text: '🔔 ' + w.watch,
                    url: 'https://t.me/' + ctx.botInfo.username + '?start=tour_' + token,
                  },
                ],
              ],
            };
      } catch {
        kind = 'search_error';
        result = [];
        view = { text: w.error, buttons: [] };
      }
    }
    if (!(await active(group))) {
      outcome(ctx, 'auto_off');
      return true;
    }
    outcome(ctx, 'no_receipt', 'processing', context.language);
    const entry = { ...context, answer: view.text, kind, matches: result };
    await log.record(entry, 'pending').catch(logFailure);
    let sent;
    try {
      sent = await ctx.reply(view.text, { ...opts, ...(view.buttons.length ? extra(view.buttons) : {}) });
    } catch (err) {
      // Transport timeouts do not prove that Telegram rejected a message.
      const code = Number(err?.response?.error_code);
      const rejected = Number.isInteger(code) && code >= 400 && code <= 599;
      await log.record(entry, rejected ? 'failed' : 'unknown', null, rejected ? String(code) : null).catch(logFailure);
      throw err;
    }
    const id = sent?.message_id;
    if (Number.isSafeInteger(id) && id > 0) {
      await Promise.all([log.record(entry, 'confirmed', id).catch(logFailure), inbox.sent(token, id)]);
    } else {
      await log.record(entry, 'unknown').catch(logFailure);
    }
    return true;
  }
  async function direct(ctx) {
    const cb = ctx.callbackQuery;
    const start = ctx.message?.text?.match(/^\/start(?:@\w+)?\s+tour_([0-9a-f]{24})\s*$/i);
    const action = cb?.data?.match(/^tour:(on|off):([0-9a-f]{24})$/);
    if (!start && !action) return false;
    if (cb) await ctx.answerCbQuery().catch(() => {});
    const token = start?.[1] || action[2],
      owner = ctx.from.id;
    const item = await inbox.get(token, owner);
    const w = words(item?.query?.lang || { uz: 'uz', en: 'en' }[ctx.from.language_code] || 'ru');
    if (!item) {
      await ctx.reply(w.expired);
      return true;
    }
    if (action?.[1] === 'off') {
      await inbox.stop(token, owner);
      await ctx.reply(w.stopped);
      return true;
    }
    if (
      clarification(item.query) ||
      !(await active(item.group_id)) ||
      item.query.windows.at(-1)[1] < today()
    ) {
      await ctx.reply(w.expired);
      return true;
    }
    const info = summary(item.query);
    if (item.subscribed) {
      await ctx.reply(w.active + '\n' + info, extra(stopRow(w, token)));
      return true;
    }
    if (start) {
      await ctx.reply(info + '\n' + w.consent, extra([[button(w.subscribe, 'on', token)]]));
      return true;
    }
    try {
      const existing = await matches(item.query);
      const subscription = await inbox.subscribe(
        item,
        owner,
        existing.map((o) => o.id),
      );
      if (!subscription) {
        await ctx.reply(w.limit);
        return true;
      }
      const current = existing.length ? cards(item.query, existing) : { text: info, buttons: [] };
      await ctx.reply(
        w.active + '\n' + current.text,
        extra([...current.buttons, ...stopRow(w, subscription)]),
      );
    } catch {
      await ctx.reply(w.error);
    }
    return true;
  }
  let running = false;
  async function tick(telegram) {
    if (running) return;
    running = true;
    try {
      await log.purge().catch(logFailure);
      for (const item of await inbox.due()) {
        try {
          if (!(await active(item.group_id))) continue;
          const seen = new Set(item.seen.map(String));
          const fresh = (await matches(item.query)).filter((o) => !seen.has(String(o.id))).slice(0, 3);
          if (!fresh.length) continue;
          const ids = fresh.map((o) => o.id),
            w = words(item.query.lang),
            v = cards(item.query, fresh, w.newOffer);
          if (!(await inbox.reserveAlert(item.token, ids))) continue;
          try {
            await telegram.sendMessage(
              item.owner_id,
              v.text,
              extra([...v.buttons, ...stopRow(w, item.token)]),
            );
          } catch (err) {
            if (err.code === 403) await inbox.stop(item.token, item.owner_id);
            if (err.code === 429) await inbox.releaseAlert(item.token, ids);
          }
        } catch {
          console.warn('[group-tour] alert unavailable');
        }
      }
    } finally {
      running = false;
    }
  }
  async function initialize() {
    await inbox.init();
    await log.purge().catch(logFailure);
  }
  return { group, direct, tick, initialize };
}
module.exports = { createTourAuto };
