---
title: 'I Still Have to Study'
tags:
  - career
  - essay
  - ai
art:
  undraw: studying
published: true
date: 2026-12-31 14:20:00
updated: 2026-12-31 14:46:13
description: 'I still spend my evenings studying, even though I can no longer bring myself to tell other developers to do the same.'
---

I used to nag junior developers about studying. Sure, you can make a living writing code for now, I'd tell them, but keep this up and in a few years you'll be no use to anyone. I made such a fuss you'd think the world would end if they didn't crack open a book that very evening.

I don't say that much anymore.

Turns out you can get away with doing a pretty convincing impression of a developer without putting in all those hours of study. In fact, they're much better at the job than I was at their level.

That last sentence looks a bit odd now that I've written it down. If they're so much better than I was, who's doing the impression here?

I had my reasons for going on about it. Studying paid off handsomely for me.

Apparently, according to my [2021 year in review](/2022/01/2021-retrospective), I decided to make a commit to this blog every single day that year. I even posted a screenshot of my beautifully green GitHub contribution graph. I admitted that keeping the streak alive when I was busy had led to some pretty pointless commits and that the writing had gone downhill toward the end of the year. Just below that I'd announced my plans to study Rust and Kubernetes the following year. I must have been one busy frontend developer.

There's plenty I studied back then that I'd struggle to explain today. But what a treat it was when a problem came up at work that I'd recently spent hours wrestling with at home. Everybody runs into problems on the job. I went home and made up more work for myself, so I was bound to get lucky occasionally.

Even if I wrote ten forgettable posts just to get my daily commit in, I figured I'd come out ahead if one of them came in handy later. And if someone asked how I knew that, I could casually mention I'd been looking into it the other day and slip them a link to my blog.

After a few years of this I had a great deal of advice for junior developers. It's awfully easy to tell someone, "Well, it worked for me." Just leave out the other nine posts.

## When I felt like a real developer

When I was learning to analyze web performance, I spent an absurd amount of time in the Performance tab of Chrome DevTools. Hitting Record and refreshing the page was easy enough. Then what? The screen filled up with little bars in every color imaginable. Eventually I'd pick a particularly long one and zoom in, only to find a whole lot more bars underneath.

Say I click a button to sort a list of products and it takes forever for the order to change. Is the sort slow? Or did it finish ages ago and the browser is taking its sweet time drawing everything in the new order? As the person who clicked, all I know is it's slow.

There was one part of this I was quietly proud of. Follow those bars far enough and sometimes you'd end up staring at a single line of JavaScript with no source map. Chrome could pretty-print it for you, but the variables were still called things like `e`, `t`, and `n`. At some point I got pretty good at reading minified code.

If I'd seen those names in a code review I'd have given someone an earful. How on earth am I supposed to know what that means? Meanwhile, I was rather taken with my own ability to work out exactly what `e` was. In moments like that I felt like a real developer.

Once, in an interview, I told a story about working my way through some minified JavaScript. I was pretty pleased with myself. The reply came back:

"I guess AI did a good job of reading it for you."

Hang on. _I_ read that.

That stung a little.

After spending so much time learning performance analysis, I taught a course on it. I knew exactly what had frustrated me most as a beginner. Surely I could explain that part well.

Here's a screenshot I took in Chrome DevTools while writing _Frontend Performance Optimization Deep Dive_.

![Chrome's Performance panel shows onclick and sortProducts under the click event. The Bottom-up table lists 333.2 ms of total time for sortProducts.](./images/study-click.png)

If I'd put this up in class and said, "See how we're spending 333 ms in `sortProducts`?" I know what my younger self would have been thinking.

"Sure, I can see that once you click there. How did you know where to click?"

Find the yellow `Event: click` bar and work your way down to `onclick`. Right below it, `sortProducts` is almost exactly as wide. We spent nearly the entire click handler inside that function. Easy enough when someone crops the recording for you. Open the whole thing for the first time and good luck even finding that yellow bar. Getting to this screenshot was what I wanted to spend time on in class.

These days I ask a junior developer, "There seems to be quite a delay between clicking this button and seeing the screen change. Mind taking a look?" That's pretty much my part done. They export a Chrome recording as JSON, hand it to AI, and soon come back with an explanation of where the time went. I might point out what's worth investigating. They don't need to ask me how.

I'd do the same. The very question I wanted to spend all that time on in class, where to start looking among hundreds of bars, is the first thing you can ask AI about a recording of your own site.

When I was [writing my first book](/2025/05/why-i-wrote-a-book-in-the-age-of-ai) and when I taught, I often said I wanted to spare other people some of the trouble I'd been through. I meant it. I suppose I also hoped they'd be spared that trouble by reading something I'd written or taking my class. Otherwise, why would I be so disappointed that everyone got what I wanted for them and somehow I got left out?

And after all that wounded pride in the interview, I handed AI some minified JavaScript. It reads it far better than I do. Usually I'm delighted when AI takes an annoying chore off my hands. This one hurt. I guess I was pretty proud of being able to read that one line of code.

Meanwhile, [right up until I started writing this](/en/2026/12/perfetto-sql-chrome-trace), there I was in Chrome again. I hadn't even scrolled on my blog, yet the table of contents had read the scroll position and triggered layout. How much had that delayed the first paint? I collected twenty recordings of my blog and Naver's homepage and wrote SQL to investigate. Apparently I now need to look at those colorful bars in SQL, too.

Sometimes, as I'm studying, it strikes me how incredibly primitive the whole exercise is. The more I study, the more often I get that feeling.

I used to be the sort of person who'd see a junior handing a recording to AI and say, "That's convenient now, but what are you going to do when you have to figure it out yourself?" These days I wonder when exactly that day is coming. AI will be a lot better by then, too.

I don't have to go far back. In [a post this April](/en/2026/04/ai-only-amplifies-what-you-see) I wrote a whole section called "So we still need to study." And of all things, I picked performance as my example. Telling AI to fix a bloated bundle caused by duplicate dependencies works better than vaguely asking it to fix performance. To ask that question you have to know at least that much yourself.

I still find it easier to get AI to do things when I know more about the subject. But if a junior asked, "So should I go home after work and spend my evenings in Chrome like you did?" I'd hesitate to say yes.

I've little doubt I'm still benefiting from those evenings. But if this person puts in as many hours as I did, will they have as much to show for it by the time they're as far along in their career as I am? I can't promise them that. Come to think of it, I can't even promise it to the guy going home from my desk tonight.

## My last Deep Dive

It's funny to put the two books I'm working on side by side.

One is [_Node.js Deep Dive_](/en/2026/02/nodejs-deep-dive-beta-reader). With a whole bunch of requests in flight, how can I go through several `await`s and still get my original request ID out of `AsyncLocalStorage`? I follow questions like that into the Node.js source and write up what I learn.

The other, [_Who Learns to Make the Judgments That Remain?_](/2026/09/who-learns-to-judge-beta-reader), is my first book of essays. AI lets us skip right over the bits of code that once stopped us in our tracks. I talked to other developers because I wanted to know where and how people starting out today would learn the things we learned while we were stuck.

In one manuscript I'm asking the reader to follow me just one more function call down. In the other I'm wondering whether it makes sense to tell someone who never needs to look inside that function to study the way I did. A few years ago I could have saved myself an entire book of essays and just told them to read the Node.js book.

I've decided that _Node.js Deep Dive_ will be my last book in the series.

My second book, [_npm Deep Dive_](/2025/05/npm-deep-dive-is-out-now), was the last one to come out in print. From my third, [_Frontend Performance Optimization Deep Dive_](/2026/07/frontend-performance-deep-dive-is-out-now), it's been ebooks only. At 1,458 pages, I'd have thought twice about printing that one myself.

Writing the Node.js book, I felt particularly bad for my editor. Even if we don't sell a single copy, I've had my fill of studying Node.js. But if even I'm wondering who'd buy a book this ridiculously long these days, how can I ask someone else to spend all that time editing a manuscript I wrote so I could study?

Now that it's the last one, I'm a little sad. For one thing, I have no idea what to study next.

When I sit down to outline a book, there are sections I could start writing today and others where I get the heading down and draw a complete blank. Left to my own devices I'd probably keep happily digging into the things I already know. But once a heading is sitting there in the table of contents, I have to learn enough to fill in the gap. Enough to explain it to somebody else, no less.

For years, if I came home wondering what to study that evening, all I had to do was open yesterday's unfinished manuscript. The table of contents was my study plan.

I'm sure I'll keep poking around in Chrome without anyone asking me to. But what about those headings I put off for ages because I didn't even know where to start? Will I go out of my way to study those things now?

As an author I expected to be sad if fewer people wanted books like these. I hadn't expected to lose my bearings as a student, too.

I had a dream as a developer. By the time I retired, I wanted to understand at least half of what goes on in the frontend.

Say you type the address of this blog into your browser and hit Enter. A moment later you're reading this post. How much of what happened in between could I explain? By the time I've said, "The browser sends a request to the server," I've already glossed over a whole pile of things I don't know. How did the browser know where my server was? What exactly did it send, and how? I set out to learn a bit of frontend development and here I am down in the operating system, and the browser hasn't received a single line of HTML yet.

That's why I said half. I figured I'd have plenty to keep me busy until retirement.

Now I can ask about every detail I glossed over in that one sentence. If I get lost halfway through an explanation I can interrupt and ask again. I can ask where Chrome actually sends the request, pick up the source code there, and ask again when I get stuck.

Everything I'd planned to learn a little at a time over a lifetime, I can now look into the moment I get curious. Tell me a few years ago that something like this was coming and I'd have asked every day when I could get my hands on it.

I can't imagine a better time to be learning. So why does it feel so bittersweet?

## 433 runs and a book I shelved

There was another book I'd promised to send my publisher a draft of by the end of the year. The working title was _Can I Merge This AI-Written Frontend Code?_ I wanted readers to close the book, open their company's repository, and think, "Right, now I know which checks our service needs."

I built a writing app and asked Claude Code and Codex to add various features. When streaming text back from an AI proofreader, all 45 implementations parsed the entire response from the beginning every time another piece arrived. But I tried search and delete ten times each and didn't see the bugs I'd anticipated even once. It was hard to make a case for requiring a whole list of checks across frontend development.

I rewrote the first chapter around autosave. If I opened another document 0.1 seconds after an edit, I lost the edit twice in ten attempts. I had a great time writing up why it happened those two times. Then I read it back.

"I'm really not sure what I'm supposed to do after reading this book."

That wasn't feedback from a reader. That was me reading my own work.

I tried a different topic altogether. _AI Won't Write Code Our Way._ What if a repository has both old and new code and AI keeps copying the old way? This time I ran the experiment on Supabase Studio. I decided up front that if a few lines of instructions fixed it, I'd scrap the book.

I checked three conventions. The agents broke them 19 times in 30 attempts. I wrote four lines of rules in the repository and ran the experiment again. Zero violations in 28 attempts.

I'd written those rules specifically for the tasks at hand, so I couldn't very well claim four lines would do the trick everywhere. Still, I'd run coding agents 433 times since October and I had four lines of advice for the reader. That's a blog post. Who'd pay for a book?

The stuff I could fill chapters with went stale fast. In October I had Sonnet implement proofreading five times. It never ran the build on its own. In December it did so five times out of five. The model, the tools, and the Next.js version had all changed, so I couldn't say what did it. Imagine spending all that time explaining how to stop an agent from walking away without running the build. Two months later I'd have felt pretty silly.

Remember "Let's think step by step" from the days of studying prompt engineering? [In 2022 that one phrase helped models solve math problems](https://arxiv.org/abs/2205.11916). Now [OpenAI says reasoning models don't need it](https://developers.openai.com/api/docs/guides/reasoning-best-practices). Meanwhile, [watch xQc building a Roblox game](https://www.youtube.com/watch?v=jNshDparTv8). He [yells into a mic for cars](https://gizmodo.com/streamer-xqc-is-rage-prompting-a-video-game-with-openais-help-he-should-probably-relax-2000852426) and winds up with [a pretty convincing town to drive a police cruiser around in](https://www.dexerto.com/twitch/xqc-is-building-a-roblox-game-with-claude-and-his-ai-workers-already-took-a-break-to-play-it-3436077/).

A few years is a good run, actually.

[Chapter 6](https://github.com/revfactory/harness-engineering-with-cc/blob/d81b72bb1ef8dc454801a671b06ffa6f43cec575/ex-06-12-pr-review-skill-md/.claude/skills/pr-review-orchestrator/SKILL.md#L36-L113) of [_Harness Engineering with Claude Code_](https://www.hanbit.co.kr/books/B2817272480?code=B2817272480), published on June 11, 2026, uses `TeamCreate` to start an agent team and `TeamDelete` to disband it. [Claude Code 2.1.178 came out five days later](https://github.com/anthropics/claude-code/releases/tag/v2.1.178) and [both tools were gone](https://github.com/anthropics/claude-code/blob/v2.1.200/CHANGELOG.md#L318-L320). If you'd bought the book on release day and diligently read one chapter a day, that would have been the day you opened chapter six. My book wasn't even out yet.

I spent a month agonizing over it, tearing up the outline and rewriting chapter one. Be specific about requirements. Write good tests. I'd heard all that in code reviews long before I ever saw AI. Get specific and the advice aged fast. Stick to what would last and why buy a book about AI? Maybe trying to teach people how to use AI well was a fool's errand.

At the top of my revision plan dated December 26, in bold, I'd written:

> I'm not dropping the book. I'll revise it and keep writing.

Two days later, on December 28, I emailed my publisher. I was dropping the book.

## How much do I actually like studying?

Once I'd shelved the book I wondered what I should study when I got home from work. Then it occurred to me to wonder why I had to study anything when I got home from work.

I used to be certain I'd fall behind if I didn't study hard. I still feel that way sometimes. Then I look at how I work these days and suspect I'd be just fine if I took my evenings off. I, too, [spend my workday bouncing between Claude Code sessions writing prompts](/en/2026/11/how-attention-disappears).

Looking back, I got pretty lucky. I'd come home, dig into something for fun, and find a use for it at work. I wrote about what I'd learned here, got opportunities to teach, and wrote books. I changed jobs and got some pretty good raises along the way. For a long time, pursuing my curiosity and getting paid more took me in much the same direction.

So I could spend hours on a weekend staring at Chrome without giving much thought to what good it would do me. If it wasn't useful today, it would come in handy eventually. And quite often it did.

I never really had to work out how much I liked studying for its own sake.

Sometimes I imagine having today's Claude Code back when I first started programming. Would I ever have opened the React source? Let's say I did. I highlighted a bit I couldn't understand, asked about it, got a plausible answer, and changed my code accordingly. It worked. Would I have gone back to reading the source or gleefully moved on to building the next feature?

Probably the latter. When I was starting out, the best part was seeing something I'd made actually work.

It's easy now to say I studied React because I was curious how it worked under the hood. But ask someone who has until the end of the day to figure out why their code doesn't work whether they're curious. Of course they're dying to know. Subtract the sheer panic of having to fix it by tomorrow and I'm not sure how much pure intellectual curiosity you'd have left.

There must have been plenty of times I started looking because I had no choice, got interested somewhere along the way, and kept poking around the neighboring code long after I'd fixed the problem. Would I have gotten that far if I'd known the answer from the start?

And there I was, nagging people who'd just started programming to stick around and read the neighboring code even after they'd found the answer.

Something in [an essay by Seongmin Park](https://seongminpark.com/coding-by-hand/) made me laugh. He gives an example for people who struggle to spend time on an unproductive hobby, another for people who struggle to invest time in something they'll never use, and a third for people who struggle to enjoy something for its own sake. All three are the same: "reading a novel for fun."

I've never picked up a novel for fun and wondered how much of a raise I'd get for finishing it. Why, then, do I sometimes wonder what the hell I'm doing staring at Chrome for fun? Probably because for years the pleasure of poking around Chrome came with the pleasure of getting a raise.

Will studying this way make me more useful to my employer in the future? Honestly, I'm not counting on it. If I were picking a weekend activity for the good of my career, I doubt I'd be counting how many times Chrome ran layout.

One of the great things about being a developer, I always thought, was getting paid to do what I enjoyed. I'll probably keep making a living as a developer and writing code for fun after hours. It's just dawning on me that what I should study to earn more and what I can't wait to get back to the minute I get home might be entirely different things.

I feel a little cheated. It took me ages to get into the habit of studying after work. Now that I've finally got the hang of it, this happens.

Do I plan to stop? No. I'm still having fun.

Back to that blog post I was looking at just before writing this. In the first recording, the layout triggered by the table of contents started about 17 ms _after_ the first content appeared. I figured I could leave it out when counting time spent on layout before first paint. Then I loaded the same post five times. Once, the first content appeared while that layout was still running.

How do I count that one?

That's the sort of thing I'm curious about. Nobody's going to give me a raise for figuring it out. But after staring at it for a while, when I finally start to get a sense of what's going on, there's a very particular pleasure in knowing something I didn't know a little while ago.

Rereading [my 2021 year in review](/2022/01/2021-retrospective) for this post, I stopped scrolling just below the screenshot of my GitHub contribution graph.

![My GitHub contribution graph from my 2021 year in review. Nearly every square from January through December is green.](./images/git-contribution-graph.png)

In the middle of complaining about the pointless commits I'd made to keep the streak alive, I'd written this:

> Still, one thing I liked about making a commit every day was that it got me away from work for even ten minutes to study something.

I spent all day programming at work. Then I went home, and what did I do to get away from work for ten minutes? Studied programming. I can barely remember which of the things I learned that year proved most useful on the job. I still know exactly what I liked about those ten minutes.

Was I making a commit every day because I loved studying or because I was afraid I'd fall behind if I skipped a single day? Probably both.

These days, taking a day off doesn't make me nearly as anxious. I don't really expect my pay to go up in proportion to the hours I put in, either. What's left, I think, is just the love of learning.

It's strange. I've finally reached a point where I can study purely for the pleasure of it, and I've never felt more foolish doing it.

I used to worry that if I stopped studying I'd be a lousy developer. These days I doubt I'd be all that bad a developer if I stopped.

But I don't think I'd much like the person I'd be if I did.

I still have to study.

I haven't figured out even half of what goes on in the frontend yet.
