---
title: '<em>Judgment</em> Remains, but Who Pays for It?'
tags:
  - essay
  - ai
  - career
  - software-engineering
published: true
date: 2026-12-03 11:34:00
description: 'I said in a talk that judgment remains, yet job postings for the role that made its living from that judgment have fallen 85% since 2021. This essay works out when judgment gets paid for, and what choices are left to people whose judgment does not.'
series: 'Judgment in the AI Era'
seriesOrder: 4
art:
  undraw: hiring
---

## Table of Contents

## Judgment Remains, but Hiring Has Fallen

On November 26, at the JobKorea Product Conference, I gave a talk arguing that "the boundaries of making collapse, and the boundaries of judgment remain."[^1] AI now does the work of the hands that type code and draw mockups, but the judgment that tells whether the result is right stays with people. In [Part 2](https://yceffort.kr/en/2026/06/when-job-titles-blur) I went a step further and wrote that "as production got cheaper, the market started pricing judgment higher."

But what happened at the companies I have worked for does not fit that claim. At my current company, every web publisher was moved into a frontend developer role as a matter of company policy. Some app developers were moved to web along with them. At my previous company, publishing work that used to be outsourced was being brought in for frontend developers to do.

A web publisher, a job title common in Korea, turns design mockups into HTML and CSS and checks that the screen holds up across browsers and screen sizes and that accessibility is preserved. It is also the role that has worked with what I called, in the talk, the core of design: "the eye that knows whether this screen works in front of a user." In the job categories on Saramin, a Korean job board, publisher postings numbered 1,339 in November 2021 and 195 in June 2026.[^2] Postings for frontend, my own field, fell from 3,141 to 906 over the same stretch.

I said judgment remains, yet hiring is falling both for the role that has exercised that judgment the longest and for the role that inherited its work. This essay works out the conditions under which that judgment leads to hiring. By "paid for" I mean whether a company hires someone specifically to exercise that judgment, and I do not cover wages. Who pays for the judgment that remains?

## The Claim That Judgment Gets More Expensive

Let me first restate my own claim. When the cost of making something drops, the bottleneck moves from the making step to the choosing step. Even with ten drafts on the table, one person decides which of them fits this product, and the value of the person at the bottleneck goes up. The evidence I gave in Part 2 was designer hiring. You would expect demand for designers to fall as production is automated, but in Figma's 2026 survey, 47% of hiring managers said demand for designers had increased.[^3]

The work publishers have done needs this kind of judgment too. In studies measuring how well AI turns a mockup into a screen, the places where AI was weak overlapped with the places publishers used to guard. Figma2Code, published at ICLR this year, gave models entire Figma files and had them generate code.[^4] The output looked close to the original, but it was full of absolute positioning copied straight from coordinates and arbitrary values such as `w-[123px]`. Even GPT-5, which scored highest on visual fidelity, had arbitrary values in 37.72% of its style classes. That is code that breaks easily when the screen size changes and is hard to fix later. On accessibility, AI-generated code had fewer violations than human-written code on basic items such as color contrast and alt text, but AI was weak at more complex handling such as ARIA attributes.[^5]

What AI is weak at is layout that holds across screen sizes, structure that can be maintained over time, and complex accessibility handling. Making has become cheap, and someone still has to pick out these three things in what gets made. But the fact that the judgment is needed does not tell us whether a company will hire someone dedicated to it. In my earlier posts I did not separate those two things clearly enough.

## Postings Fell 85% for Publishers and 71% for Frontend

On Saramin, postings for publishers and frontend developers have fallen. Here is how the number of postings changed by job category.[^2]

| Period       | Publisher | Frontend | Backend/Server |
| ------------ | --------: | -------: | -------------: |
| Nov 2021     |     1,339 |    3,141 |          4,243 |
| Mar-May 2023 |     1,165 |    2,870 |          3,377 |
| May-Jun 2025 |       415 |    1,435 |          2,145 |
| Apr-Jul 2026 |       195 |      906 |          1,790 |

Publisher postings fell 85%, frontend 71%, and backend 58%. Developer hiring was shrinking across the board in this period, but not every role shrank by the same amount.

Publisher postings were not falling from the start. Postings matching the search term "웹퍼블리셔" (web publisher) on JobKorea rose from 864 in April 2018 to 1,308 in October 2020,[^6] and Google search volume in Korea peaked in 2022.[^7] The changes at the two companies I worked for began before AI coding tools arrived. Saramin's publisher postings fell 13% from November 2021 to March 2023, 64% over the next two years, and then halved again in the year from May 2025. The direction was set before AI, and the pace of decline picked up after 2023.

In the United States the same change happened earlier. There is no separate "publisher" title there, and building screens with HTML and CSS is folded into the frontend developer's job. In January 2019, Chris Coyier wrote that frontend developers were splitting into people centered on JavaScript and people focused on HTML, CSS, design, and accessibility.[^8] That was written before AI coding tools.

Frontend is no exception. Saramin's frontend postings have fallen 71% since November 2021. The drop of 2,235 postings is nearly twice the publisher drop of 1,144, and the rate of decline is steeper than backend's 58%. In May 2023 there were 85 frontend postings for every 100 backend postings, and by June 2025 there were 67.

Figures from abroad point the same way. In data from the talent analytics firm TalentNeuron, frontend developer postings worldwide fell 25% in the year from January 2024, while full-stack developer postings rose 9%.[^9] On Indeed in the US, web developer postings in early 2025 were more than 60% below early 2020. Software engineer, the most common title, was down 49%.[^10] Just as the publisher's work was folded into frontend, I think frontend work is being folded into roles called full-stack or product engineer. What happened to publishers is happening to my own field too.

The postings that remain are clustered in a few places. On Wanted, a job board heavy on IT companies, there were 11 web publisher postings and 261 frontend developer postings on November 30. Jumpit had 3 web publisher postings, all of them also looking for a frontend developer.[^11] Of the 18 postings on the first page of a JobKorea search for "퍼블리셔" (publisher), 5 were contract roles or projects stationed at a client's site, and 3 were financial-sector projects.

Fewer postings does not mean a matching drop in the number of people employed. In the same Indeed article, US tech employment fell 2% in 2024 but was still 19% above 2019, and the author wrote that there is no smoking gun linking the drop in postings to AI.[^10] What posting counts tell us is how much companies want to hire new people.

The need is unchanged, but far fewer places hire someone specifically to do that work.

## Companies Don't Care Much About That Kind of Thing

When I look at screens made by AI, the things I most often see needing a human touch are accessibility and UI that comes out subtly off. One example is when AI occasionally misreads design information handed over through Figma MCP (a connector that passes a design's structure and properties to AI), so the screen drifts a little from the mockup. Because it is wrong only occasionally rather than every time, it is hard even to point at what exactly the problem is.

I am not the only one who runs into this. One engineer who implemented a design through Figma MCP wrote that several components relied on fixed pixel values that broke layouts on smaller screens.[^12] In another write-up, corner radii that were originally on the left of an image came out on the right.[^13] A Korean review also notes that when the layer structure was complex, the output sometimes differed from what was intended.[^14] In Figma2Code as well, models tended to copy coordinates and values from Figma metadata as they were.

Yet companies don't care much about this kind of thing. This is where I look for the reason publishers are no longer hired separately.

I think there is a reason they don't care. These failures are invisible to the company. Unlike an outage that takes the service down, they don't set off alerts, and they rarely show up in the metrics the company checks every day.

The banner case from my talk was the same kind of failure. While filtering event attributes for safety, the AI also removed the tracking code that counts impressions. The banner displayed fine, but not a single impression was recorded. The tests didn't know, the type checker didn't know, and neither did I. The person who found it was a marketer who saw an empty cell in the aggregate report. That failure surfaced because someone was counting that number. For most of the failures publishers used to prevent, nobody is counting.

I think that is why companies came to see the publisher's work as something frontend developers, and even developers in other roles, could do. I often see screens with awkward interactions and poor accessibility, built by frontend developers unfamiliar with publishing or built quickly with AI. But that drop in quality does not appear in any number the company looks at. From the company's side, it is reasonable to judge the loss tolerable. I am not sure whether that is the right choice. To call it wrong not to staff against an invisible loss, you have to put a number on that loss.

Saying companies don't care does not mean they don't want that quality. In the Figma survey I cited in Part 2, 58% of hiring managers named visual polish as one of the five most important skills for designers, and more than 45% also pointed to collaboration, systems thinking, and product strategy.[^3] The companies I worked at did not eliminate publishing work either. They merged it into the frontend developer's job. They demand the quality but do not keep anyone dedicated to it. The question to ask, then, is whether the people who inherited the work were also given the time and the standards to maintain that quality.

There are kinds of judgment that companies do staff separately. When a security judgment is wrong, the incident makes the news, a fine follows, and someone is held responsible. Outages are the same. When the service goes down, someone gets paged, and the name of the person who found the cause is remembered. I read the financial-sector projects among the remaining publisher postings the same way. The financial sector is a place where regulators separately check accessibility for people with disabilities and older users,[^15] and in such places an accessibility failure is visible to the company.

The fact that a judgment is needed is not enough for a company to hire someone specifically for it. As far as I have seen, the judgment companies staff separately was judgment whose failures are visible to the company when it is wrong, and for which someone is held responsible.

## Choices for People Whose Judgment Isn't Paid For

By this standard, people whose judgment isn't paid for have three choices.

**First, move to work where failures are visible.** A publisher becoming a frontend developer is this choice. When a screen's behavior breaks, support tickets come in and it becomes an incident. But plain frontend development that stops at implementing screens has its limits. As shown above, frontend postings have fallen 71% too. A frontend developer broadening into a product engineer who also handles the server, or going deeper into tracking down problems inside the browser and the runtime, is the same choice. This is what I should have said in the talk. You have to move your work toward where judgment is needed, and that judgment has to be one the company values.

This choice is not purely an advantage. In the new place, the years you have built up are not recognized as they are. When someone who worked as a publisher for a long time applies as a frontend developer, the company reads their frontend experience. I have spent ten years on frontend, and I am in the same position the moment I take on server work.

**Second, make the invisible failure visible.** Performance went this way first. A slow screen was also once a failure the company couldn't see, but once Core Web Vitals began to be collected, it became a number the company looks at. [The post on this blog about sending app WebView metrics to an observability stack](https://yceffort.kr/en/2026/10/cwv-to-tempo-and-mimir) is that kind of work too. The same approach can be used for accessibility and screen quality: put automated checks into the deployment pipeline, count violations, and keep a record of cases where a screen broke. This is what I called "codifying judgment" in Part 2, where I wrote that you can't give everyone an expert's eye, but you can give them the checklist an expert looks at.

Making failures visible mixes three things: counting failures, writing down the criteria for judgment, and checking those criteria automatically. Of these, the items that can be checked automatically move to tools. In the study cited above, what AI did better than humans was color contrast and alt text, both of which automated checkers catch. Writing a criterion down does not mean it can all be checked automatically. "Can the user tell what to do next?" can be written down, but applying it screen by screen and sorting out the exceptions is done by a person. The same goes for failures that are only counted. Crash counts show up on a dashboard, but finding the cause still falls to a person. What is left for someone who takes the second choice is applying the criteria automated checks can't catch, and fixing the failures that have been counted.

**Third, look outside the company for someone who will pay for that judgment.** In [my July post](https://yceffort.kr/en/2026/07/frontend-past-present-after-agents), I named an on-call specialist market, such as accessibility audits and web performance consulting, as one of the places frontend expertise would remain. If there is a place outside the company that recognizes that value, I think that is meaningful too. But as I wrote in the same post using type design as an example, judgment remaining and being able to make a living from that judgment are different matters.

## What I Chose

I chose the first. These days my work is less about building screens and closer to finding causes inside the browser and the runtime, such as [the conditions under which Chrome merges layers](https://yceffort.kr/en/2026/11/sticky-z-index-layerize) or [why a view transition killed the tab on iOS](https://yceffort.kr/en/2026/11/view-transition-webkit-snapshot-leak). Crashes and outages are failures the company can see. The posts on this blog widening to [a brokerage's WebSocket server](https://yceffort.kr/en/series/websocket-trade-server) go in the same direction.

I can't say I moved only because that work needs judgment more. I don't think the judgment that protects accessibility is needed any less than the judgment that finds the cause of a crash. What I followed was what gets paid for, more than what is needed.

In [Part 3](https://yceffort.kr/en/2026/06/learning-what-ai-cant-do) I wrote that organizations talk about quality while what they actually reward is speed, and that avoiding learning under that structure is rational adaptation. In this essay I am telling you to move toward judgment the company values. It is the same kind of adaptation. In Part 4 I am telling readers to follow a structure I described as a problem in Part 3, and I have nothing more to say than this: companies are heading that way, and to work at a company you have to go along with that current to some degree.

The quality publishers used to protect has come to the frontend developers who inherited their work. I am one of them. But if the people who inherited it follow the pay and move to work where failures are visible, preventing invisible failures gets pushed behind other work. In [my April post](https://yceffort.kr/en/2026/04/ai-only-amplifies-what-you-see), I wrote that I had noticeably seen more interfaces with poor accessibility, and that "it's unclear who will maintain quality." I can now say it a little more clearly. As long as it isn't paid for, fewer people will protect that quality as their own job.

There are also fewer people to teach it. In Part 3 I wrote that judgment is cultivated less because the friction that used to make people learn it has disappeared. What I saw this time is a different path. Even where judgment has already been built up, when fewer people are dedicated to it, the next person has fewer chances to learn alongside them and have their work reviewed.

## Who Takes On the Judgment That Remains?

In the talk I said the boundaries of judgment remain. But it was hasty to speak as if the people who have exercised that judgment would keep having jobs. I inherited the publisher's work, and I too am moving to work where failures are easier to see. It is a choice I need to make, but that choice alone does not solve the problem of screen quality that I inherited.

If a company still wants that quality, then when it merges the work it also has to allocate the time and the standards for checking that quality. It can't stop at deciding who is responsible. It also has to decide what comes first when that work collides with other work. If it keeps pushing that time behind other work while demanding the quality, even people who have the judgment will find it hard to use it fully. What I should have said alongside it in the talk is that the company also has to recognize, as work, the time spent on the judgment that remains.

[^1]: [After the Boundaries Are Erased, Who Learns to Judge?](https://research.yceffort.kr/slides/jobkorea-2026-who-learns-to-judge) (slides in Korean), JobKorea Product Conference "Scattered Boundaries, Shaken Standards", 2026-11-26.

[^2]: Total posting counts shown on Web Archive snapshots of Saramin's job category pages. Publisher: [2021-11-07](https://web.archive.org/web/20211107180922/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=91), [2023-03-09](https://web.archive.org/web/20230309171757/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=91), [2025-05-31](https://web.archive.org/web/20250531155157/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=91), [2026-06-09](https://web.archive.org/web/20260609063254/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=91). Frontend: [2021-11-07](https://web.archive.org/web/20211107180904/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=92), [2023-05-10](https://web.archive.org/web/20230510045424/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=92), [2025-06-13](https://web.archive.org/web/20250613072723/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=92), [2026-07-18](https://web.archive.org/web/20260718090420/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=92). Backend/server: [2021-11-03](https://web.archive.org/web/20211103204933/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=84), [2023-05-10](https://web.archive.org/web/20230510045425/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=84), [2025-06-20](https://web.archive.org/web/20250620050816/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=84), [2026-04-15](https://web.archive.org/web/20260415170848/https://www.saramin.co.kr/zf_user/jobs/list/job-category?cat_kewd=84). Saramin counts are by job tag, so a single posting can be counted under several roles. Snapshot dates differ by role, so each table row covers a range of two to three months, and no snapshot of the publisher category from April 2023 through April 2025 shows a count. JobKorea figures count postings containing the search term, so they cannot be joined to the Saramin figures.

[^3]: Andrew Hogan, [Why demand for designers is on the rise](https://www.figma.com/blog/why-demand-for-designers-is-on-the-rise/), Figma, 2026-02-10. The full report is available from the [report page](https://www.figma.com/reports/design-hiring-study-2026/).

[^4]: Gui et al., [Figma2Code: Automating Multimodal Design to Code in the Wild](https://arxiv.org/abs/2604.13648), ICLR 2026. Table 2.

[^5]: Suh, Tafreshipour, [Human or LLM? A Comparative Study on Accessible Code Generation Capability](https://arxiv.org/abs/2503.15885), 2025.

[^6]: Web Archive snapshots of JobKorea's site search. [2018-04-05](https://web.archive.org/web/20180405043147/http://www.jobkorea.co.kr/Search/?stext=%EC%9B%B9%ED%8D%BC%EB%B8%94%EB%A6%AC%EC%85%94), [2020-10-30](https://web.archive.org/web/20201030034053/http://www.jobkorea.co.kr/search/?stext=%EC%9B%B9%ED%8D%BC%EB%B8%94%EB%A6%AC%EC%85%94).

[^7]: [Google Trends](https://trends.google.com/trends/explore?date=2016-01-01%202026-11-30&geo=KR&q=%EC%9B%B9%ED%8D%BC%EB%B8%94%EB%A6%AC%EC%85%94,%ED%94%84%EB%A1%A0%ED%8A%B8%EC%97%94%EB%93%9C,%EB%B0%B1%EC%97%94%EB%93%9C,%ED%92%80%EC%8A%A4%ED%83%9D), South Korea, monthly values for the search term "웹퍼블리셔" converted to yearly averages.

[^8]: Chris Coyier, [The Great Divide](https://css-tricks.com/the-great-divide/), CSS-Tricks, 2019-01.

[^9]: Kari McMahon, [Does AI spell the death of front-end engineering?](https://leaddev.com/ai/does-ai-spell-death-front-end-engineering), LeadDev, 2025-08-21. Data provided to LeadDev by TalentNeuron.

[^10]: Brendon Bernard, [The US Tech Hiring Freeze Continues](https://www.hiringlab.org/2025/07/30/the-us-tech-hiring-freeze-continues/), Indeed Hiring Lab, 2025-07-30.

[^11]: [Web publisher postings on Wanted](https://www.wanted.co.kr/wdlist/518/939) and [web publisher postings on Jumpit](https://jumpit.saramin.co.kr/positions?jobCategory=17), 2026-11-30.

[^12]: Oikon, [Can AI tools implement designs perfectly?](https://dev.to/oikon/can-ai-tools-implement-designs-perfectly-h36), DEV Community, 2025-10.

[^13]: Chinwike Maduabuchi, [Design to code with Figma MCP](https://blog.logrocket.com/ux-design/design-to-code-with-figma-mcp/), LogRocket, 2026-11.

[^14]: 곽혜림, [Figma MCP 사용법과 코드 변환 테스트 후기](https://brunch.co.kr/@smootart/15) (How to use Figma MCP, with a code conversion test, in Korean), 2025-04.

[^15]: Financial Services Commission of Korea, [On-site review meeting on improving financial accessibility for people with disabilities and older adults](https://www.fsc.go.kr/po010101/85193) (in Korean), 2025-08-29. The release reviews adoption by sector of voice OTP devices, text-based consultation for deaf customers, and a simplified mode in financial apps.
