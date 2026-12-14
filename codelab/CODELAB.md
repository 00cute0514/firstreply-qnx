# One range reading on QNX 8.0

**A 12-minute, five-exercise lab for an embedded developer.** A docking robot has a range service and a client. Both executables are in the image. The robot sometimes wakes without a reading. What can you learn from the files, and what must you measure on target?

**Start here.** Download [index.html](index.html) and open the saved file in a browser. You can also use **Codelab** in the [local inspector](../README.md). No installation, network connection or evaluation account is needed for the five exercises. Progress lives in this tab. Use **Check answer** to get feedback, **Hint** if you are stuck, and **Next lesson** after a correct answer. Refresh to start over. The optional guest run requires an SDP license.

By the end you will have identified the resource path, synchronized two launches, matched a channel permission, broken your proposed wait with a counterexample, and calculated a first-read budget.

## 1. Find the endpoint

Open [ranged.c](../target/ranged.c#L53). Look at the fourth argument of `secpol_resmgr_attach()`. Follow the definition of `DEVICE` near the top of the file. Compare it with the first argument of `open()` in [dock.c](../target/dock.c#L24).

**Try it.** Choose the name the client should open. Is it the image path, the service's executable name, or the resource path?

<details>
<summary>Check the path and explain the message</summary>

Choose `/dev/range`. The file `/proc/boot/ranged` contains program code. Running that program attaches a different name that clients can use. In this example the client calls `read()`. The QNX resource manager framework delivers an I/O message to the server's registered read handler. The handler supplies a buffer and a byte count for the reply.

Look for `io.read` and `io.read64`, then inspect `serve_read()`. On the first call it has up to 13 bytes to return. A later read on the same open control block can reach the end. The wrapper adds a policy handle, so the path is one argument later than in the ordinary `resmgr_attach()` signature.

[QNX reference for the policy-aware attach call](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/secpol_resmgr_attach.html)
</details>

## 2. Hold the client for up to half a second

In a `[+script]` block, the ampersand lets the startup script continue while `ranged` initializes. With no barrier, a client that starts in 20 ms can beat a server that needs 180 ms.

```text
[+script] .dock = {
    on -T range_srv_t ranged &
    # Insert your one-line command here.
    on -T dock_t dock
}
```

**Try it.** Enter one internal command for a maximum wait of 500 ms. First try a typo such as `/dev/rang`. Check how the feedback changes when you correct the name.

<details>
<summary>Check the syntax and units</summary>

```text
waitfor /dev/range 0.5
```

The internal command checks for a successful `stat()` on the path. The timeout is in seconds and supports one decimal place. Omitting it uses 5.0 seconds. A fixed delay cannot express what you are waiting for. The barrier can release earlier if the service becomes ready. Using a third polling argument belongs to the separate utility.

The inspector's repair uses the default five seconds explicitly. This short exercise uses half a second so you can investigate its limit.

[QNX mkifs reference, especially Script files and waitfor](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.utilities/topic/m/mkifs.html)
</details>

## 3. Follow the channel

The policy names three types. A service can publish a channel with a different type from its own. Compare the last two lines.

```text
type range_srv_t;
type range_ch_t;
type dock_t;

allow_attach range_srv_t /dev/range range_ch_t;
allow dock_t range_srv_t:channel connect;
```

**Try it.** Replace just the last rule. Keep the client, class and permission. Which type belongs after `dock_t`? Include the final semicolon.

<details>
<summary>Check the exact rule</summary>

```text
allow dock_t range_ch_t:channel connect;
```

The original rule gives the client a connection to channels labeled `range_srv_t`. The attachment assigns `range_ch_t` to this channel, so that grant misses it. Without the optional type on the attach statement, the channel would inherit the server type in this example.

A channel rule alone cannot make a complete system policy. Check the effective launch privileges, public channel creation, path registration and file access as well. Review any grants required by other services before applying a diff. Never deploy this short fragment as the entire policy.

[QNX policy language, channel and path rules](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.security.system/topic/manual/secpol_language.html)
</details>

## 4. Break your own fix

Use the readiness slider in **Break the wait**. The model lets the script continue on timeout. It assumes 20 ms between release and open. A 500 ms wait can therefore release the client before a slow service is ready.

**Try it.** Find the smallest slider value that makes the open *strictly* early. Test equality first.

<details>
<summary>Check the boundary</summary>

| Stat readiness | Model result |
| --- | --- |
| 180 ms | Release at 180 and open at 200. The wait is satisfied. |
| 510 ms | Release at 500 and open at 520. The wait expired, but this schedule still reaches the path after it became ready. |
| 520 ms | Release at 500 and open at 520. The tie leaves ordering uncertain. |
| 530 ms | Open at 520, ten milliseconds early. This is the first failing value on the 10 ms slider grid. |

A startup barrier reduces races. The client must still handle open failure. A real image introduces polling costs, scheduling interference and service dependencies that this model omits. To investigate a real system, record the failed call and the startup events separately.
</details>

## 5. Locate the missed budget

Use the fourth probe in the [illustrative log](../cases/bench.frlog). Each number after `FR1` is a timestamp in microseconds on the same monotonic clock.

```text
FR1 109000 probe /dev/range 0
FR1 109350 opened /dev/range 0
FR1 111480 reply /dev/range 13
```

**Try it.** With a budget of 2,000 µs, which call alone exceeds it? Decide before selecting your answer. The final 13 is a byte count.

<details>
<summary>Check the arithmetic</summary>

| Interval | Calculation |
| --- | --- |
| Open | 109,350 − 109,000 = 350 µs |
| Read | 111,480 − 109,350 = 2,130 µs |
| First reply | 111,480 − 109,000 = 2,480 µs |
| Budget miss | 2,480 − 2,000 = 480 µs |

Choose `read()`. The read alone exceeds the budget by 130 µs. The **whole operation** exceeds it by 480 µs. A stat check cannot explain this delay. These three timestamps cannot tell you which thread ran or why the server took that long. Collect a target trace for that question.

[QNX read-handler example and message reply](https://www.qnx.com/developers/docs/8.0/com.qnx.doc.neutrino.resmgr/topic/read_write_Sample_IO_READ.html)
</details>

You should now see **5 of 5 exercises complete** in the desktop lab. The optional target guide is available from the final step.

## Transfer the lesson to the real inspector

From the repository root, with Node 22+ and npm, run the commands below independently. The intentional failures exit 1.

```sh
npm ci
npm run build
node dist/cli.js check target --overlay cases/race
node dist/cli.js check target --overlay cases/race --patch
node dist/cli.js check target
node dist/cli.js check target --trace cases/bench.frlog --budget 2000
```

The first check names `WAIT` and `CONNECT`. The preview prints a proposed diff and leaves your files untouched. The clean route passes the static check. Feeding the illustrative log still produces one late reply.

**Extension.** In the inspector, keep the two repairs, switch to `dock.c` and change the definition of `DEVICE` to `"/dev/other"`. Select **Check changes**. Predict the finding before you look. The expected code is `PATH`. Confirm that the model pauses until the two names agree. Undo the edit. If you have access to an SDP, follow the [QEMU exercise](../target/README.md) to collect a log from your guest. Compare the intervals with your own budget and keep the result separate from the teaching data.

## If you get stuck

- When the browser shows source text, download the raw HTML file and open it locally. A repository's source viewer does not execute HTML.
- A rejected command may name the wrong path, use milliseconds in place of seconds or try to run the external utility.
- An unexpected `CONNECT` after changing the startup order is the second defect. Read the label on the service's attached channel.
- For your own input, use the [supported subset and FR1 contract](../docs/evidence.md). The [target instructions](../target/README.md) distinguish guest shell commands from buildfile commands.
