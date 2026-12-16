---
name: 'Kubernetes for Frontend Developers'
title: '<em>Kubernetes</em> for Frontend Developers'
description: 'A record of opening up and measuring Kubernetes in a kind cluster, so that frontend developers running SSR do not have to treat it as a black box'
---

Once you run SSR, about half of the problems with deployment, traffic, and memory happen outside the application, in Kubernetes. Yet for frontend developers, Kubernetes tends to stay a black box of manifests that someone else wrote and that you copy. This series opens that black box one layer at a time.

Each part does not stop at explaining concepts. The rule was to reproduce and measure everything with a kind cluster and a real Next.js app: tracing the 1.5GB that disappeared in an image layer, following through iptables rules how curl reaches a ClusterIP that exists nowhere, and stacking fixes one layer at a time until the errors leaking during a rolling deploy reach zero.

If Kubernetes is new to you, I recommend starting from [Part 1](/en/2026/08/k8s-for-frontend-1) and reading in order. It begins with what deploying to a single server turns into on Kubernetes. If you only want the essentials for running a Next.js server, there is also a [27-slide deck](https://research.yceffort.kr/decks/k8s-for-frontend) (in Korean).

If you are dealing with a problem right now, start from the part that matches it in the table below. Parts 2 through 5 explain the terms you need in a table and a diagram near the top, so you can follow them without the earlier parts.

| The problem you have                                          | What to read                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------- |
| The image is large and deploys are slow                       | [Part 2: containers and pods](/en/2026/08/k8s-for-frontend-2) |
| It works locally or over port-forward, but not in the cluster | [Part 3: the traffic path](/en/2026/08/k8s-for-frontend-3)    |
| Only one pod stays busy even after adding more                | [Part 3: the traffic path](/en/2026/08/k8s-for-frontend-3)    |
| Errors spike on every deploy                                  | [Part 4: how pods terminate](/en/2026/08/k8s-for-frontend-4)  |
| A pod keeps going into CrashLoopBackOff                       | [Part 4: how pods terminate](/en/2026/08/k8s-for-frontend-4)  |
| Pods are added too late when traffic surges                   | [Part 5: autoscaling](/en/2026/08/k8s-for-frontend-5)         |
| You see OOMKilled or need to decide a pod's size              | [The pod sizing post](/en/2026/08/nodejs-k8s-pod-sizing)      |
