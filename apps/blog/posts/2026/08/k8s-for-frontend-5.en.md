---
title: "Autoscaling Is Automatic but <em>Not Instant</em>: HPA's Timeline, Measured Segment by Segment"
tags:
  - kubernetes
  - devops
  - web-performance
  - backend
published: true
date: 2026-08-10 12:00:00
updated: 2026-12-16 16:23:30
description: 'Raise traffic 12x and it takes 31.5 seconds for a new pod to receive its first request, 22.5 of them spent before the HPA notices the load. The post also covers the conditions under which the autoscaler stops responding in the five minutes right after a deploy, why scale-down comes down in steps, why memory-based HPA does not fit Node apps, and scaling ahead of time with KEDA.'
series: 'Kubernetes for Frontend Developers'
seriesOrder: 5
art:
  undraw: growth-analytics
  layout: gridChart
  hue: blue
  tone: dark
  hero: '31.5초'
---

## Table of Contents

## The Spike Alarm and 31.5 Seconds

Imitating the graph of a morning traffic rush, I raised the request rate of the experiment cluster from 10 to 121 requests per second in one step. HPA (the autoscaler that adjusts the pod count, with a 70% CPU target) was in place. Here is the record from the stopwatch that started at that moment. HPA noticed the target was exceeded and rewrote replicas (the number of pods to keep) 22.5 seconds later, the 4 new pods were created within the same second as that decision, and they became Ready (able to take requests) 22 to 23 seconds in. And the new pods **received their first real request 31.5 seconds in**. The load in between was carried entirely by the existing 3 pods, and p95 (the time within which 95% of requests got a response) slid from 9ms to 74ms, only coming back down after the expansion finished.

In [Part 1](/en/2026/08/k8s-for-frontend-1) I wrote a single line, "scale-out is automatic but not instant," and moved on. This post is the itemized bill for that line. It breaks down which segments make up the 31.5 seconds, and which of them can and cannot be shortened, stopwatch in hand. But let me say up front: this mild picture is not the whole story. When I pushed the load higher, a stretch appeared where the autoscaler stopped responding entirely. At first it looked like a vicious cycle where the very overload blinds the autoscaler, but the autopsy turned up one more accomplice. That story belongs to the second half.

This is the fifth post in the "Kubernetes for Frontend Developers" series. You can follow it without the earlier parts: the table below explains the terms you need. For more detail, see [Part 1's concept map](/en/2026/08/k8s-for-frontend-1), [Part 2](/en/2026/08/k8s-for-frontend-2) for pods and containers, [Part 3](/en/2026/08/k8s-for-frontend-3) for the traffic path, and [Part 4](/en/2026/08/k8s-for-frontend-4) for how pods terminate.

> Measurement environment: colima VM (4 CPU/8GB) on Apple M5 macOS, kind v0.32.0 (kindest/node v1.36.1, Kubernetes v1.36.1), metrics-server (15-second resolution), app is Next.js 16.2.12 standalone (node:24-slim, Node v24.19.0), same as the previous parts. The experimental Deployment inherits [Part 4's final assembly](/en/2026/08/k8s-for-frontend-4) (preStop sleep 3s, no-vacancy stride, readiness 5s) but with requests lowered to CPU 200m / limit 400m. That value exists to create a scale where "scale-out actually recovers latency" on a single machine with only 4 physical cores. HPA is autoscaling/v2, CPU 70%, min 3 / max 12. Load was driven open-loop (fixed request rate) from a client pod inside the cluster. Pre-validation taught me that closed-loop load (fixed concurrency) produces ~150rps with just 4 concurrent workers and wakes HPA before the experiment even starts, and open-loop, which keeps the set request rate even as responses slow down, is also closer to a real traffic spike.[^1] KEDA is v2.20.2, and images are pulled from a local registry (registry:2) attached to the kind network. HPA controller source quotes are pinned to the kubernetes v1.36.1 tag.
>
> Each spike experiment was measured once per condition. p95 is computed over successful requests in 15-second buckets. When HPA notices the load depends on how the two loops line up and changes from run to run, so a difference of a few seconds should not be attributed to the conditions. The load generator also stops sending new requests while more than 600 are in flight (only the run where I first found the freeze had no such cap). In the experiments set to 222rps, the rate actually recorded ranged from 107 to 181 requests per second, so I give their failure rates and p95 for reference and do not compare them directly. The measurement scripts and results are in [blog-experiments `e8dff59` k8s-for-frontend](https://github.com/yceffort/blog-experiments/tree/e8dff59c23f73e9c75017ab3c3fbd76cde0f87c1/k8s-for-frontend).

### Terms Used in This Post

| Term                    | Meaning                                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pod                     | The unit that holds the app's container and gets started and stopped. In this post, one Next.js server is one pod                                                |
| Deployment and replicas | A Deployment is the object that declares how many pods to keep, and replicas is that number                                                                      |
| HPA loop                | Every 15 seconds, HPA reads the pods' utilization, computes a target pod count (desired), and rewrites replicas                                                  |
| requests and limit      | requests is the amount of a resource a pod reserves, and limit is the most it can use. HPA's utilization counts requests as 100%                                 |
| metrics-server          | The program that collects CPU and memory usage from each node's kubelet (which starts and stops pods) and provides it to HPA                                     |
| readiness probe         | A periodic check of whether a pod is ready for requests. After consecutive failures the pod turns NotReady and gets no new connections; existing ones may remain |
| tolerance               | The range, about 10% around the target, in which HPA does not move                                                                                               |
| Stabilization window    | When removing pods, HPA looks at the values computed over the last 300 seconds and goes no lower than the largest one                                            |
| Open-loop load          | Load that keeps a fixed request rate even when responses slow down. Waiting for a response before sending the next request is called closed-loop                 |
| Blindness               | My name for the state where HPA has lost every metric it needs and cannot change the pod count                                                                   |

A new pod goes through three steps before its first request. At 1 in the diagram, usage reaches HPA; at 2, the control plane raises replicas and places the new pod on a node; at 3, requests start going to it.

<LiveDemo src="/demos/k8s-for-frontend-5/index.html?view=map&lang=en" title="Three steps before a new pod gets its first request: usage reaches HPA (1), the pod is placed (2), and requests are sent to it (3)" aspectRatio="400 / 230" maxHeight={319} />

## The Autoscaler Is a 15-Second Loop

To break the time down, we first need the shape of the loop. The HPA controller wakes once every 15 seconds (the default),[^2] reads the target pods' metrics, computes one formula, and rewrites the Deployment's replicas if needed. The formula is all of this:[^3]

```text
desiredReplicas = ceil( currentReplicas × current utilization / target utilization )
```

If 3 pods are running at 140%, double the 70% target, then ceil(3 × 140/70) = 6. Three things are worth noting here.

First, **the "utilization" in the denominator is relative to requests.** This is where the connection previewed in [Part 1](/en/2026/08/k8s-for-frontend-1) gets confirmed by measurement: the ratio is against requests, not limit, so this experiment's pods (requests 200m, limit 400m) can reach 200% utilization. If requests drift away from actual usage, the entire formula is off.

Second, **the metrics being read already carry two layers of delay.** metrics-server scrapes kubelet's stats every 15 seconds[^4] (this cluster's `--metric-resolution=15s`), and HPA reads that every 15 seconds again. Depending on how the two loops' phases interlock, it takes up to around 30 seconds for HPA to "see" a load increase. If the spike starts right after a scrape, you wait up to 15 seconds for the next scrape, and up to another 15 for that value to catch HPA's next decision cycle. In the measurements below, this detection window turns out to be the dominant term of the total delay.

<LiveDemo src="/demos/k8s-for-frontend-5/index.html?view=pipeline&lang=en" title="Usage goes through two 15-second collection intervals before it reaches HPA" aspectRatio="400 / 143" maxHeight={209} />

Third, **there is an ignore band called tolerance.** If the current/target ratio is within ±0.1 of 1.0, HPA does not move. This is why replicas do not flap while utilization wanders between 70 and 77%. Interestingly, this 0.1 was a cluster-global setting for a long time, but on this experiment cluster (v1.36), putting `spec.behavior.scaleUp.tolerance` on an individual HPA object was accepted and stored as-is. That means the [per-HPA tolerance](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) that entered as alpha in v1.33 is alive behind a default-on gate.[^5] Here is the record of checking it directly.

```text
$ kubectl patch hpa autoscale-lab --type=merge \
    -p '{"spec":{"behavior":{"scaleUp":{"tolerance":"0.2"}}}}'
horizontalpodautoscaler.autoscaling/autoscale-lab patched

$ kubectl get hpa autoscale-lab -o jsonpath='{.spec.behavior.scaleUp}'
{"policies":[{"periodSeconds":15,"type":"Pods","value":4},
 {"periodSeconds":15,"type":"Percent","value":100}],
 "selectPolicy":"Max","stabilizationWindowSeconds":0,"tolerance":"200m"}
```

Stored without rejection (0.2 is written in quantity notation as "200m"). As a bonus, this dump is also the original text of the next paragraph's default expansion policy, "4 pods or 100%, whichever is larger, every 15 seconds."

And there is **behavior**, which filters the computed result once instead of applying it directly. By default, scale-up moves up to "4 pods or 100% of current, whichever is larger" every 15 seconds, and scale-down moves only to the maximum of the values computed over the last 300 seconds (the stabilization window).[^6] Scale up fast, scale down carefully. We will see the scale-down device in the flesh in the scale-down section below.

That is the whole loop. What matters is that HPA's job ends at **rewriting the replicas number**. Actually launching pods is the chain from [Part 2](/en/2026/08/k8s-for-frontend-2) (Deployment → ReplicaSet → scheduler → kubelet), and traffic reaching the new pods is the world of [Part 3](/en/2026/08/k8s-for-frontend-3) (readiness → EndpointSlice → each node's rules). The time from spike to first request is the sum of these three layers.

## Stopwatch Breakdown: An Itemized Bill for 22.5 Seconds

Let me unfold the opening measurement segment by segment. The conditions: with a baseline of 10 requests per second flowing, at T0 I added 111 more per second (121rps total, roughly 12x). Observation used 0.5-second polling, the timestamps in pod conditions, and the pod name carried in each response.

| Segment (T0 = spike start)                       | Time (measured)          | Duration  |
| ------------------------------------------------ | ------------------------ | --------- |
| HPA first observes utilization >70%, desired 3→7 | +22.5s                   | **22.5s** |
| 4 new pods created (scheduling done)             | +21 to 22.5s (same time) | ~0s       |
| New pods Ready (readiness passed)                | +22 to 23s               | **1-2s**  |
| First real traffic reaches a new pod (fastest)   | +31.5s                   | about +8s |
| p95 recovers (74ms peak → 60ms stable)           | around +45s              | -         |
| Second expansion (desired 7→8, one pod added)    | +52.5s                   | -         |

<LiveDemo src="/demos/k8s-for-frontend-5/index.html?view=breakdown&lang=en" title="Of the 31.5 seconds from the spike to the first request, 22.5 passed before HPA noticed" aspectRatio="400 / 156" maxHeight={226} />

Pod creation is the result of HPA rewriting replicas, so it cannot precede detection, yet in the records the creation time appears first at +21s. Pod creation timestamps are truncated to the second, and the HPA field is read by 0.5-second polling that shows up about a second late: a rounding gap between channels. The real order is "desired written → pods created within the same second," and the first two rows of the table also survive as HPA event originals.

```text
$ kubectl get events --field-selector involvedObject.kind=HorizontalPodAutoscaler ...
08:22:34  New size: 7; reason: cpu resource utilization (percentage of request) above target
08:23:04  New size: 8; reason: cpu resource utilization (percentage of request) above target
```

Errors: 0 out of 24,265 requests, and p95 slid from a 9ms baseline to 74ms in the first 15 seconds, then settled around 60ms. Three things to take from this table.

First, **detection dominates.** Of the total 31.5 seconds, 22.5 were "until HPA noticed." Its length depends on how the scrape interval and the decision interval (15 seconds each in this cluster) line up, and it can stretch to around 30 seconds. By contrast, pod creation through Ready finished in 1 to 2 seconds. With the image already on the node (preloaded) and a light app, startup is not the bottleneck.

Second, **Ready and first traffic are different events.** Tracking the five new pods one by one makes the gap visible.

| New pod (from T0)     | Created | Ready | First real traffic |
| --------------------- | ------- | ----- | ------------------ |
| #1                    | +21s    | +23s  | **+31.5s**         |
| #2                    | +21s    | +23s  | +58.2s             |
| #3                    | +21s    | +22s  | +97.4s             |
| #4                    | +21s    | +22s  | +168.9s            |
| #5 (second expansion) | +51s    | +57s  | none in window     |

<LiveDemo src="/demos/k8s-for-frontend-5/index.html?view=first-request&lang=en" title="Pods 1 to 4 became Ready at about the same time, but their first requests arrived anywhere from 31.5 to 168.9 seconds in, and pod 5, added later, got none" aspectRatio="400 / 220" maxHeight={307} />

Ready finished all at once within 1 to 2 seconds, but first requests scattered from 31 to 169 seconds, and one pod never got work at all. It is exactly what [Part 3](/en/2026/08/k8s-for-frontend-3) showed. Distribution happens only once, at connection birth: connections already established over keep-alive stay pinned to the old pods, and a new pod gets work only when a new connection opens. Counting the distribution from 150 to 210 seconds after the spike, the 3 original pods held 54% of the traffic. Only six pods received requests in that window, and the busiest differed from the idlest by 3.4x (1,940 vs 577). Replica count grew to 8, but the load did not spread evenly: evidence that scale-out and load balancing are separate things.

Third, **what holds the fort in between is the existing pods.** During the 22.5-second detection window, the existing 3 pods absorbed a 12x load. This time they held at p95 74ms; what happens when they cannot hold is the blindness section below. This window is why the [sizing post](/en/2026/08/nodejs-k8s-pod-sizing) says to set minReplicas by "spike absorption headroom."

## Can We Launch Faster? Three Interventions

With the bill itemized, let me intervene in each segment. Same spike, conditions changed one at a time.

**Intervention 1: keep pods up in advance (minReplicas 6).** I kept 6 up before the spike. The first 15 seconds of p95 came out at 75ms, effectively identical to the base experiment that started from 3 (74ms). This spike could be carried by 3 pods, so the pre-provisioned headroom never showed in the early latency. Expansion still happened in this run, though: desired rose to 8 at +30s, 9 at +150s, and 12 at +165s, and from +120s p95 climbed from 179ms to as much as 1,489ms. These records alone do not tell me why the second half slowed down. The value of pre-provisioning lies not in normal-time latency but in **headroom for the limit case**, and that limit case arrives in the blindness section.

**Intervention 2: launch big at once (behavior tuning).** I loosened the scaleUp policy from "4 per 15 seconds" to "up to 12 per 15 seconds" and repeated the same spike. I expected desired to jump from 3 straight to 12, but the measurement was a staircase: 3→5 (+22.6s)→7 (+37.4s)→10 (+82.5s)→12 (+128s). behavior only lifts the cap; each cycle's desired is still set by the formula. The utilization observed at the first decision was 101%, so ceil(3 × 101/70) = 5 (in the base experiment that first observation was 142%, probably because the scrape caught the load at a different moment), and pods that just launched have no metrics yet, so they do not enter the sample (the identity of this rule is confirmed from source in the blindness section), which means each next step also climbs one stair at a time on the old sample. Indeed the second stair works out exactly to ceil(3 × 153/70) = 7. As a result, reaching 6 Ready pods took +43.9s, actually later than the base (+23.5s), and in the stretch where pods booted back to back (+30 to 45s), p95 rose to 421ms. With only 4 physical cores, startup (Node boot, Next initialization) may have contended with serving for CPU. But p95 was already 363ms in the first 15 seconds, before any new pod existed, so startup contention alone does not explain it. In short, even with the behavior cap lifted, the formula and the new pods' metric gap built a staircase, and nothing got faster.

**Intervention 3: do not pre-place the image (cold node).** I also measured the opposite direction. The experiments so far had the image preloaded on every node, so the pull segment was 0. Wipe the app image's layers from one node and make it pull again from the local registry, and this happens.

| Pull on a cold node (local registry) | Duration  |
| ------------------------------------ | --------- |
| standalone image (91MB transfer)     | **0.23s** |
| naive image (590MB transfer)         | **7.7s**  |

This is a lower bound centered on decompression cost, with no network round trips thanks to the local registry. A real remote registry adds download time on top. The moment scale-out places a pod on an unfamiliar node (a node just added, a node whose image got evicted), this time is appended right after the detection window, and its size is proportional to the transfer size measured in [Part 2](/en/2026/08/k8s-for-frontend-2). Image weight reduction is an autoscaling speed problem too.

To sum up: the detection window comes from the scrape and decision intervals. Both can be shortened by configuration, but they apply to the whole cluster, so they are hard to change for one service. Startup (1 to 2 seconds) is already short, and launching many at once did not help in this experiment. On the service side, the places to intervene come down to two: headroom to survive the detection window (minReplicas and requests sizing), and preparation that keeps startup short (small images, preloading).

One more thing worth writing down: a much larger block of time can attach to this timeline. The experiments so far always had a node ready to accept pods, but in a preliminary run with maxReplicas set too greedily, I watched 2 of the desired 11 freeze in Pending (waiting because no node has room for them). The sum of requests exceeded what the nodes could accommodate. [Part 1](/en/2026/08/k8s-for-frontend-1) said pod scaling and node scaling are different layers; this situation is that boundary. A node autoscaler (Cluster Autoscaler, Karpenter) that sees Pending takes minutes to bring up a node,[^7] and that time is added between HPA raising the replica count and the new pod being placed. I could not reproduce it on single-machine kind, so no measurement, but it deserves the note: it is the biggest variable that can follow the detection window. There is also another axis, VPA (Vertical Pod Autoscaler), which resizes a single pod, but it is outside this series' scope, so I leave only the name.

## The 146.7 Seconds the Autoscaler Stopped Responding

Now the autopsy promised in the opening. This phenomenon was not in the plan. I first met it in an early experiment that ran without the load generator's protection (an intake cap), piling requests onto keep-alive connections whether responses fell behind or not. Under that load, far past the limit, HPA did not respond harder; it stopped responding.

| Event (T0 = past-limit load starts)                     | Time (measured) |
| ------------------------------------------------------- | --------------- |
| p95 starts exploding, 10ms → 3.3s                       | within +15s     |
| All 3 pods NotReady (readiness probe timeout cascade)   | early spike     |
| HPA "did not receive metrics ... pods might be unready" | repeatedly      |
| **First desired change (3→7)**                          | **+146.7s**     |
| Back to 6 Ready                                         | +172.4s         |
| First traffic to new pods                               | +157 to 180s    |
| p95 recovered to 889ms                                  | +225s           |

desired did not budge from 3 for 146.7 seconds. Meanwhile p95 soared to 18.7 seconds, and **27% of requests failed**: 5,452 of 20,138 (5,255 TIMEOUT, 149 ECONNREFUSED, 48 ECONNRESET). The load did not wake the autoscaler; it put it to sleep. The HPA event originals from that stretch state the cause of death plainly.

```text
$ kubectl describe hpa autoscale-lab   # events excerpt from the blind stretch
Warning  FailedGetResourceMetric       (x10 over 6m36s)  horizontal-pod-autoscaler
  failed to get cpu utilization: did not receive metrics for targeted pods
  (pods might be unready)
Warning  FailedComputeMetricsReplicas  (x10 over 6m36s)  horizontal-pod-autoscaler
  invalid metrics (1 invalid out of 1), first error is: failed to get cpu
  resource metric value: ...
```

The front of the chain is clear. When overload deepens the response queue, the readiness probe's requests line up in the same event loop. The probe's default timeout is 1 second,[^8] so even with the app working perfectly hard, the check fails 3 in a row and the pod goes NotReady (exactly [Part 3](/en/2026/08/k8s-for-frontend-3)'s removal timeline). And, as the events say, HPA failed to receive metrics and withheld judgment. That much is observation; the remaining question is the connective. Does going NotReady really drop you from the metrics? I went down into the HPA controller source. The sentence in those events comes from here in `pkg/controller/podautoscaler/replica_calculator.go` (v1.36.1).[^9]

```go
removeMetricsForPods(metrics, ignoredPods)
removeMetricsForPods(metrics, unreadyPods)
if len(metrics) == 0 {
  return 0, 0, 0, time.Time{}, fmt.Errorf("did not receive metrics for targeted pods (pods might be unready)")
}
```

It deletes the metrics of pods classified as unready from the sample, and if the remaining sample is 0, it withholds judgment with that error. If some sample is left and its utilization is over the target, it fills in the missing pods at 0% and recalculates. If that result is near or below the target, it leaves the pod count alone.[^10] Then what is unready? `groupPods` in the same file splits it like this for the CPU metric.[^11]

```go
if resource == v1.ResourceCPU {
  var unready bool
  _, condition := podutil.GetPodCondition(&pod.Status, v1.PodReady)
  if condition == nil || pod.Status.StartTime == nil {
    unready = true
  } else {
    if pod.Status.StartTime.Add(cpuInitializationPeriod).After(time.Now()) {
      unready = condition.Status == v1.ConditionFalse || metric.Timestamp.Before(condition.LastTransitionTime.Time.Add(metric.Window))
    } else {
      unready = condition.Status == v1.ConditionFalse && pod.Status.StartTime.Add(delayOfInitialReadinessStatus).After(condition.LastTransitionTime.Time)
    }
  }
  if unready {
    unreadyPods.Insert(pod.Name)
    continue
  }
}
```

Read it and it is not "NotReady means excluded." There are two branches. A pod whose `cpuInitializationPeriod` has not yet elapsed since startup, that is, **a recently born pod**, is excluded if NotReady, and excluded even when Ready if its metric is stale relative to the last state transition. It is a grace device to keep young pods, whose CPU numbers are contaminated by startup cost, out of the decision, and its length is set by a flag of kube-controller-manager, the control plane program that runs the HPA controller (`--horizontal-pod-autoscaler-cpu-initialization-period`), which defaults to **5 minutes**.[^12] A pod past the grace period, by contrast, is excluded only if it turned NotReady within 30 seconds of starting and has not changed since, that is, if it looks like it was never ready. In other words, **a long-running pod stays in the sample even when overload flips it NotReady.**

Then why did the measured blindness happen? The answer was in the pods' age. Because I rolled the Deployment before each run to change settings, most serving pods at spike time were 2 to 3 minutes old, inside the 5-minute grace window (one run had an older pod mixed in, covered below). And in all three runs, HPA moved again right after "serving pod creation + 5 minutes."

| Run where HPA froze             | Serving pods created | Created + 5min | First desired change (measured) |
| ------------------------------- | -------------------- | -------------- | ------------------------------- |
| First discovery (no intake cap) | 08:04:01-08          | 08:09:01-08    | +146.7s = 08:09:13              |
| 222rps, probe 3s                | 10:00:15             | 10:05:15       | +197.0s = **10:05:15 exactly**  |
| 222rps, probe 1s                | 10:14:55-56          | 10:19:55-56    | +196.8s = 10:20:01              |

The length of the freeze was set not by the depth of the load but by **the time remaining until the pods turned 5 minutes old.** If this reading is right, pods past 5 minutes should show no blindness under the same load. So as a final verification, I ran it again with the same load generator and probe settings, changing only one thing: the pods had been aged 63 minutes.

| Spike set to 222rps (probe timeout 3s) | ~2-minute-old pods (right after deploy) | 63-minute-old pods            |
| -------------------------------------- | --------------------------------------- | ----------------------------- |
| First desired change                   | **+197.0s** (created+5min)              | **+26.8s** (normal window)    |
| Expansion                              | only 3→6 within the load                | +26.8s 6, +41.7s 9, +72.1s 12 |
| Failure rate                           | 19.1% (7,342/38,399)                    | **7.4%** (1,711/22,993)       |

The old pods bounced through NotReady in the overload just the same, but they never left the sample, and HPA moved as soon as the first detection window closed. Failures continued until expansion to 12 finished at +194s. Even with expansion working, the first two minutes past the limit hurt, but HPA at least did not lose the basis for its decision.

So the accurate name for this phenomenon is not "overload blindness" but **"post-deploy blindness."** Right after a rollout, every pod sits inside the 5-minute grace window, and if a spike lands in that window and the probes collapse on top of it, HPA loses the entire sample. Both conditions must coincide, but I do not think the combination is rare. Deploying right before a traffic event is common, and the young pods that deploy created are exactly the ones that receive the event's first spike. [Part 4](/en/2026/08/k8s-for-frontend-4) said that hanging dependencies on liveness turns an outage into a restart storm; this is also the readiness edition of that. As long as the probe shares the serving queue, deep overload invites traffic loss and autoscaler blindness at the same time. Had it been liveness, restarts would have piled on as well.

<LiveDemo src="/demos/k8s-for-frontend-5/index.html?view=blind&lang=en" title="How overload right after a deploy leads to HPA blindness" aspectRatio="400 / 241" maxHeight={334} />

Then under what load do probes collapse? With an intake-capped open-loop load, same right-after-deploy condition, I varied only the intensity to find the boundary.

| Open-loop spike (right after deploy, probe timeout 1s) | 143rps (near the limit) | 222rps (about 1.6x the limit)      |
| ------------------------------------------------------ | ----------------------- | ---------------------------------- |
| First desired change                                   | +32.2s (normal window)  | **+196.8s** (only at created+5min) |
| Worst p95 bucket                                       | 1.6s                    | 5.6s                               |
| Failure rate                                           | **0%** (0/30,064)       | **26.3%** (8,112/30,838)           |

> **143rps and 222rps hold only for this experiment's configuration.** The limit here is a theoretical ceiling that assumes CPU is the only bottleneck. This app spends about 8.7ms of CPU per request, so 3 pods' limit (0.4 cores each, 1.2 in total) caps out around 138 requests per second; 143rps sits at that edge and 222rps is about 1.6x. With different requests (200m here) the moment HPA moves changes, and with a different limit (400m) or pod count the ceiling changes. For another service, start from the estimate `pods × limit ÷ CPU time per request`, but confirm it with a load test: Node's single thread, IO, and the CPU left on the node can all make the real limit lower.

At 143rps there was no blindness. Even though the pods were equally inside the 5-minute grace window, only one of the 3 pods went NotReady, for about 5 seconds, and came back. The metrics of pods that stay Ready remain in the sample even inside the grace window, so HPA could keep deciding. The slowest 15-second bucket in this run had a p95 of 1.6 seconds. At 222rps, all 3 pods went NotReady, and desired did not move until the 5-minute window ran out. HPA freezes when two conditions meet: **the pods must be inside the 5-minute grace window, and within it the queue must run deep enough to break the probes.**

What looks like a prescription that buys the probes time is raising timeoutSeconds. I raised the readiness timeout from 1 to 3 seconds and repeated the same 222rps.

| Spike set to 222rps (right after deploy) | probe timeout 1s     | probe timeout 3s         |
| ---------------------------------------- | -------------------- | ------------------------ |
| First desired change                     | +196.8s              | +197.0s                  |
| Worst p95 bucket                         | 5.6s                 | 2.3s                     |
| Failure rate                             | 26.3% (8,112/30,838) | **19.1%** (7,342/38,399) |

The thaw came at effectively the same moment either way: each run's own "created + 5 minutes." Raising the timeout did not shorten the freeze. The recorded failure rate went from 26.3% to 19.1% and the worst p95 bucket from 5.6s to 2.3s, but the two runs sent different numbers of requests, so I cannot credit that to the timeout. Under a load where the queue waits more than 3 seconds, you still have to wait for the 5-minute window to end. More fundamentally you need probe responses that bypass the serving queue, or backpressure at the intake (accepting only as much as you can process), and that design is beyond this post's scope.

The three runs froze in slightly different ways. In the first run and the probe-3s run, the utilization recorded by HPA was empty: true blindness, with no sample left. In the probe-1s run, though, utilization read 199% even while HPA was frozen. One pod in that run had survived from the previous one and was 10 minutes old. Past the grace period, it stays in the sample, while the other two pods are NotReady and get filled in at 0%. The average becomes (199 + 0 + 0) ÷ 3, about 66%, which is within tolerance of the 70% target, so HPA does not add pods. I did not record per-pod metrics, so this is a reading based on the source's rules, but those rules explain both why HPA did not scale with utilization on display and why it scaled as soon as 5 minutes passed. Having a few old pods in the mix does not make you safe.

What to take away here is the diagnostic. **If HPA did not move during a spike, look at `kubectl describe hpa`'s events before staring at desired.** If "pods might be unready" is stamped there, or if utilization is far over the target and desired still does not move, check the probe settings together with the time of the last rollout. If the rollout was within 5 minutes, you are in the same state as this post's reproduction.

## Interlude: Calling In More Cooks

Let me park the structure so far in one analogy: calling in more cooks at a restaurant as customers pour in.

| Restaurant                                                                   | Autoscaling                                           |
| ---------------------------------------------------------------------------- | ----------------------------------------------------- |
| A manager who walks the floor every 15 minutes                               | The 15-second HPA loop                                |
| The judgment call "orders are heavy for the table count"                     | Utilization vs target, relative to requests           |
| Phoning an on-call cook and waiting for them to arrive                       | Pod startup (short if the image is there)             |
| New cooks only get orders from newly seated tables                           | keep-alive connection pinning (Part 3)                |
| A rule that skips rating a new cook who stops working in the first 5 minutes | The 5-minute metric grace after startup               |
| The day everyone is new and the floor blows up, ratings go blank             | Post-deploy blindness (5-min window × probe collapse) |
| Watching for 30 minutes after guests leave, then releasing cooks one by one  | Scale-down stabilization window (300s)                |
| Checking the reservation book and calling people in before the dinner party  | KEDA cron preemptive scaling                          |

Two things to keep from the analogy: the manager's patrol interval (detection window) is a separate clock from how fast cooks arrive (startup), and the most reliable response is knowing in advance when the rush comes (preemptive scaling).

## Coming Down by the Stairs: Scale-Down

I also put a stopwatch on what happens after the load drains. Cut the spike while scaled out to 12, and utilization falls below target immediately, but replicas do not come down right away.

| Event (T1 = load removed) | Time (measured) |
| ------------------------- | --------------- |
| Utilization under target  | within +15s     |
| desired stays at 12       | **for 304s**    |
| desired 12 → 8            | +304s           |
| desired 8 → 3             | +319s           |

The relevant stretch of the watch log:

```text
+299s  hpa=[12 0]  deploy=[12 12]   # utilization is 0% but desired is still 12
+305s  hpa=[8 0]   deploy=[8 8]     # the window slides, first stair
+320s  hpa=[3 0]   deploy=[3 3]     # second stair, termination sequences begin for 5 pods
```

Twelve pods sat unchanged for over 5 minutes, then came down to 3 in two stairs 15 seconds apart. This is the **stabilization window (default 300s)** from earlier, in the flesh. HPA does not discard each cycle's computed value; it holds the last 300 seconds' worth, and in the downward direction applies only **the maximum among them**. As the window slides through time, the maximum inside it drops 12 → 8 → 3, and replicas following it like stairs is the record above. It is a device against round trips on choppy traffic, scaling down and right back up (paying the detection window again in between), so I think the right way to read this 5 minutes of conservatism is as insurance, not cost.

<LiveDemo src="/demos/k8s-for-frontend-5/index.html?view=replicas&lang=en" title="The pod count grows within a minute but takes 5 minutes to start shrinking. Both charts share the same time scale and come from different runs" aspectRatio="400 / 248" maxHeight={343} />

And the 9 pods coming down here ride [Part 4](/en/2026/08/k8s-for-frontend-4)'s termination sequence in full: the SIGTERM-vs-routing race, the preStop 3 seconds, the keep-alive connection hostage drama, all of it. If your service scales down often, Part 4's prescriptions are working every day in ordinary autoscaling, not just at deploy time.

## Why Memory Doesn't Work

What happens if HPA's metric is memory instead of CPU? The [sizing post](/en/2026/08/nodejs-k8s-pod-sizing) foreshadowed with V8's habits that this is a trap in Node.js, and this time I reproduced it to the end with HPA attached. On a Deployment with memory requests 128Mi (with no load, container memory is 36Mi, or 28% utilization; these are the working set values that `kubectl top` shows) I hung an HPA with a 40% memory target, ran load for about 3 minutes, and cut it.

| Event (memory 40% target, 2 replicas to start) | Observation (measured)                         |
| ---------------------------------------------- | ---------------------------------------------- |
| Idle                                           | Memory 36Mi per pod, 28% utilization           |
| Load flows (about 3 min)                       | Memory 71-89Mi, utilization 54%, over target   |
| Scale-out                                      | desired 2 → 3 → 5 → 7 → 8 (max reached)        |
| **10 minutes after load removed**              | Swollen pods stuck at 58-64Mi, average 41%     |
| Scale-in                                       | **None. Still 8** (through end of observation) |

Three scenes from the watch log:

```text
(before load)      hpa=[2 28]  mem=[36Mi 36Mi]
(under load)       hpa=[5 54]  mem=[85Mi 89Mi | new pods 36Mi]
(10 min after)     hpa=[8 41]  mem=[58~64Mi x4 | new pods 40~46Mi]
```

Two mechanisms overlap. First, the memory of pods that lived through the load did not come down: ten minutes later they were still at 58-64Mi, 1.7x their idle value. That points the same way as the [sizing post](/en/2026/08/nodejs-k8s-pod-sizing)'s measurements, where V8 did not readily return a grown heap to the OS. Second, dilution of the average. The new pods brought in by expansion never saw the load and sit around 40Mi, and the average utilization mixed with the swollen pods lands at 41%, inside the tolerance band of the 40% target. A value with no grounds to scale down and none to scale up, so HPA keeps 8 as they are. CPU is a consumable that returns to 0 when the work ends, but this app's memory did not come down once it rose, and with average dilution layered on, scale-in never happened. So for a Node service, I think it is safer to use memory as an OOM defense line (limit) and as sizing material than as a scaling signal.

## Scaling That Knows the Clock: KEDA

Even if the detection window is hard to shrink, predictable spikes can skip detection entirely: commute hours, the lunch peak, a broadcast slot, traffic whose clock you know. HPA has no concept of time, but put [KEDA](https://keda.sh/) (Kubernetes Event-driven Autoscaler) on top and a cron trigger lets you declare "at least N during this window."[^13] KEDA does not replace HPA; it is a layer that creates and steers one, so hang a cpu trigger alongside and unpredicted load is still caught the usual way.

The setup is one ScaledObject. Delete the existing HPA (ownership overlaps on the same target) and hang cron and cpu triggers side by side.

```yaml
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: autoscale-lab
spec:
  scaleTargetRef:
    name: autoscale-lab
  minReplicaCount: 3
  maxReplicaCount: 12
  triggers:
    - type: cron # traffic whose clock you know: at least 9 inside the window
      metadata:
        timezone: Asia/Seoul
        start: 50 8 * * *
        end: 0 11 * * *
        desiredReplicas: '9'
    - type: cpu # unpredicted load is caught the usual way
      metricType: Utilization
      metadata:
        value: '70'
```

I replayed the 143rps spike (the very load that reactive scaling let slide to a 1.6-second p95) inside the cron window, already expanded to 9.

| Same 143rps spike | Reactive (HPA, from 3 pods) | Preemptive (KEDA cron, from 9 pods) |
| ----------------- | --------------------------- | ----------------------------------- |
| Scale-out wait    | +32.2s (detection window)   | **0s (already up)**                 |
| Worst p95 bucket  | 1.6s                        | **114ms**                           |
| Failure rate      | 0% (0/30,064)               | **0%** (0/30,094)                   |

At this load the reactive setup also survived without errors, but the p95 explosion during the detection window disappeared wholesale. And we saw in the previous section that a 222rps right after a deploy freezes the reactive setup until the 5-minute window ends. What this contrast says is plain: **the fastest scale-out is the one that finished before the spike arrived.** As an aside, a batch-style workload that can rest completely at night can go all the way to scale-to-zero with minReplicaCount 0 plus a cron window (an HTTP service taking user traffic needs a separate request-based device to wake from 0, which is the territory of a dedicated add-on). Of course, preemptive scaling does not work on spikes whose clock you do not know; then the place to return to is, again, headroom to survive the detection window, that is, minReplicas and requests.

## Five Things to Check Before the Spike Arrives

Distilling this post's measurements into questions you can put to your own service.

**1. Is the HPA's denominator (requests) based on measurement?**

```bash
kubectl get hpa -o custom-columns=NAME:.metadata.name,TARGET:.spec.metrics[0].resource.target.averageUtilization
kubectl get deploy my-app -o jsonpath='{.spec.template.spec.containers[0].resources.requests}'
```

The denominator of utilization is requests. If requests is a copied value, then 70% is a copied target too. How to set it is what the [sizing post](/en/2026/08/nodejs-k8s-pod-sizing) is about, in its entirety.

**2. Is there headroom to survive the detection window?**

From the start of the spike until HPA detects it and a new pod takes requests, the existing pods must carry the load. That headroom depends on minReplicas and on how much more each pod can handle. Even at 70% of requests there may be room up to the limit, so instead of looking at the ratio alone, compare your normal load with a limit confirmed by a load test.

**3. Do the probes survive overload?**

```bash
kubectl describe hpa my-app | grep -A3 "unready\|invalid metrics"
```

If this log appears during a load test, the blindness scenario has reproduced. Look at probe timeoutSeconds, how entangled the probe path is with the serving queue, and whether the last rollout was within 5 minutes. Right after a deploy, every pod is inside the metric grace window, the most blindness-prone hour there is.

**4. Do the nodes that will scale out have the image?**

```bash
kubectl get events --sort-by=.metadata.creationTimestamp | grep -i "pulling\|pulled"
```

If an actual download is stamped at every expansion, pull time is being appended behind the detection window. Review image size ([Part 2](/en/2026/08/k8s-for-frontend-2)) and a pre-pull strategy.

**5. Is a memory-based HPA hanging on a Node service?**

If one is, check on a graph whether scale-in ever happens. If replicas do not come down after load drains, you are in the same state as this post's reproduction.

## What kind Does Not Show

The timelines here are missing a few segments that a real cluster would have.

- **The time to start a new node.** There was always a node ready to accept pods. When nodes run short, the time the node autoscaler takes to start a server comes first, and I could not measure it here.
- **The time to download the image.** In the spike experiments the image was already on the nodes. Even the 0.23 and 7.7 seconds of the cold-node experiment are lower bounds from a registry on the same laptop.
- **The time for a load balancer to register a new pod.** Load went to the Service from inside the cluster. If a load balancer targets pods directly, the time to pass its health checks and join the targets is added.
- **CPUs on separate servers.** The load generator, the pods, and the control plane shared 4 cores. Values such as the 421ms p95 with the looser behavior policy may include that effect.

## Wrap-up: An Itemized Bill of Time

- **Spike to first request took 31.5 seconds, and the dominant term is the detection window (22.5s).** It is delay from a scrape and a decision that each happen every 15 seconds. Startup (1-2s) is already short, and the roughly 8 seconds from Ready to first traffic belong to keep-alive distribution ([Part 3](/en/2026/08/k8s-for-frontend-3)).
- **Image preparation made the clearest difference.** Pre-provisioning (minReplicas) did not change early latency at this load and is insurance for the limit case; mass-launching (behavior) was blocked by the staircase the formula and the new pods' metric gap build (3→5→7→10→12) and got nothing faster; image preparation (size, preload) separates a cold node's 7.7s (naive) from 0.23s (standalone).
- **For 5 minutes after a deploy, overload blinds the autoscaler.** HPA drops NotReady pods within 5 minutes of startup (cpuInitializationPeriod) from its sample, so when probes collapse under a spike right after a rollout, the whole sample vanishes, or the missing pods are filled in at 0% and expansion is held back. Every measured freeze (146.7s, 197s) lifted right after "pod creation + 5 minutes," and running the same load settings against pods aged 63 minutes scaled normally at +26.8s. Raising the probe timeout (1→3s) does not hasten the thaw. Diagnose from describe hpa's "pods might be unready" and the time of the last rollout.
- **Scale-down is a 304-second staircase.** The maximum held by the 300-second stabilization window built the 12→8→3 stairs, and the descending pods ride [Part 4](/en/2026/08/k8s-for-frontend-4)'s termination sequence.
- **The memory HPA never scaled in for this app.** Pods that grew 2→8 in three minutes of load stayed stuck at 8 after the load drained, because memory did not come down and the new pods diluted the average.
- **A spike whose clock you know skips detection.** The 143rps spike that reactive scaling let slide to a 1.6-second p95, KEDA's cron preemptive scaling absorbed at a worst p95 of 114ms.

This part measured the time it takes for the herd's size to change. The next and final piece of the series is **how much to mold a single pod**: requests and limits, NODE_OPTIONS and the heap, and how it all becomes the bill. The [Node.js pod sizing post](/en/2026/08/nodejs-k8s-pod-sizing) holds that answer as the series' terminus.

[^1]: [Grafana k6: Open and closed models](https://grafana.com/docs/k6/latest/using-k6/scenarios/concepts/open-vs-closed/). Explains the difference and how a closed model sends fewer requests as responses slow down.

[^2]: [Kubernetes `v1.36.1` `pkg/controller/podautoscaler/config/v1alpha1/defaults.go` L40-L54](https://github.com/kubernetes/kubernetes/blob/v1.36.1/pkg/controller/podautoscaler/config/v1alpha1/defaults.go#L40-L54). The 15-second period, the 5-minute downscale stabilization window, the 5-minute CPU initialization period, and the 0.1 tolerance are all set here.

[^3]: [Horizontal Pod Autoscaling: Algorithm details](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/#algorithm-details) (Kubernetes documentation). Explains the formula and the order of its exceptions.

[^4]: [Kubernetes Metrics Server](https://kubernetes-sigs.github.io/metrics-server/). It describes itself as collecting metrics every 15 seconds for autoscaling.

[^5]: [Feature Gates](https://kubernetes.io/docs/reference/command-line-tools-reference/feature-gates/) (Kubernetes documentation). `HPAConfigurableTolerance` entered as alpha in v1.33 and has been on by default since v1.35.

[^6]: [Horizontal Pod Autoscaling: Default behavior](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/#default-behavior) (Kubernetes documentation). Shows the default scale-up and scale-down policies as YAML.

[^7]: [Karpenter](https://karpenter.sh/docs/). It watches for pods the scheduler could not place and provisions nodes that fit them. I did not measure how long that takes; it depends on the cloud and the instance type.

[^8]: [Liveness, Readiness, and Startup Probes: Configuration fields](https://kubernetes.io/docs/concepts/workloads/pods/probes/#configure-probes) (Kubernetes documentation). `timeoutSeconds` defaults to 1 second and `failureThreshold` to 3.

[^9]: [Kubernetes `v1.36.1` `pkg/controller/podautoscaler/replica_calculator.go` L94-L98](https://github.com/kubernetes/kubernetes/blob/v1.36.1/pkg/controller/podautoscaler/replica_calculator.go#L94-L98)

[^10]: [Kubernetes `v1.36.1` `pkg/controller/podautoscaler/replica_calculator.go` L137-L155](https://github.com/kubernetes/kubernetes/blob/v1.36.1/pkg/controller/podautoscaler/replica_calculator.go#L137-L155)

[^11]: [Kubernetes `v1.36.1` `pkg/controller/podautoscaler/replica_calculator.go` L443-L463](https://github.com/kubernetes/kubernetes/blob/v1.36.1/pkg/controller/podautoscaler/replica_calculator.go#L443-L463). I omitted two comment lines from the original.

[^12]: [Horizontal Pod Autoscaling: Pod readiness and autoscaling metrics](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/#pod-readiness-and-autoscaling-metrics) (Kubernetes documentation). Gives 5 minutes as the default of `--horizontal-pod-autoscaler-cpu-initialization-period` and recommends setting it to cover the startup duration.

[^13]: [KEDA 2.20: Cron scaler](https://keda.sh/docs/2.20/scalers/cron/). `desiredReplicas` sets how many replicas to keep between `start` and `end`.
