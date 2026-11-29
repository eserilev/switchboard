// -*- mode: Bluespec; -*-
// The phone app's pairing screen and link (SPEC 41.4, 41.5, 42): `web/phone.js`
// (the states idle, scanning, starting, waiting, paired), the app's commands
// `phone_pair_start`, `phone_pair_wait` and `phone_unpair`, its reconnect loop
// (`keep_up`), and `sb pair` on the computer. A reload of the page (after pairing,
// after Unpair, or a restart of the app) shows the pairing screen when no pairing
// file is there.
//
// The rules: one attempt at a time; a failure always comes back to a screen that
// can try again, with no restart; the link is up only for a phone the hub lists.
// The old steps break one rule each and must fail.
module phone {
  type Ui = str // "idle", "scanning", "starting", "waiting", "paired"

  var ui: Ui
  var shown: bool      // the pairing screen shows
  var running: int     // pairing commands that run now
  var file: bool       // paired.json is saved
  var link: str        // "down" or "up"
  var hubOpen: bool    // sb pair runs and its code is unused
  var listed: bool     // the hub lists this phone
  var failed: bool     // an attempt failed since the last restart
  var restarts: int    // restarts of the app
  var retried: bool    // a phone paired after a failure, with no restart between

  action init = all {
    ui' = "idle", shown' = true, running' = 0, file' = false, link' = "down",
    hubOpen' = false, listed' = false, failed' = false, restarts' = 0, retried' = false,
  }

  // The page loads again: the pairing screen shows when there is no pairing.
  action reloadPage(f: bool): bool = all { ui' = "idle", shown' = not(f), running' = 0 }

  action RunSbPair = all {
    hubOpen' = true,
    ui' = ui, shown' = shown, running' = running, file' = file, link' = link,
    listed' = listed, failed' = failed, restarts' = restarts, retried' = retried,
  }

  // A tap on Scan or Use this text. `guard` is the one-attempt check of phone.js.
  action tapWith(guard: bool): bool = all {
    shown, not(file),
    if (guard) ui == "idle" else ui != "paired",
    ui' = "starting", running' = running + 1,
    shown' = shown, file' = file, link' = link, hubOpen' = hubOpen, listed' = listed,
    failed' = failed, restarts' = restarts, retried' = retried,
  }
  action Tap = tapWith(true)

  action Scan = all {
    shown, ui == "idle",
    ui' = "scanning",
    shown' = shown, running' = running, file' = file, link' = link, hubOpen' = hubOpen,
    listed' = listed, failed' = failed, restarts' = restarts, retried' = retried,
  }
  action ScanFails = all {
    ui == "scanning",
    ui' = "idle", failed' = true,
    shown' = shown, running' = running, file' = file, link' = link, hubOpen' = hubOpen,
    listed' = listed, restarts' = restarts, retried' = retried,
  }
  action ScanGives = all {
    ui == "scanning",
    ui' = "starting", running' = running + 1,
    shown' = shown, file' = file, link' = link, hubOpen' = hubOpen, listed' = listed,
    failed' = failed, restarts' = restarts, retried' = retried,
  }

  // phone_pair_start: the handshake works only while sb pair runs with an unused code.
  action StartOk = all {
    ui == "starting", hubOpen,
    ui' = "waiting",
    shown' = shown, running' = running, file' = file, link' = link, hubOpen' = hubOpen,
    listed' = listed, failed' = failed, restarts' = restarts, retried' = retried,
  }
  // `back` is how the screen comes back after a failure: phone.js shows step 1 again.
  action failWith(back: bool): bool = all {
    ui == "starting" or ui == "waiting",
    ui' = if (back) "idle" else ui, running' = running - 1, failed' = true,
    // A failed wait used the code up: sb pair ends.
    hubOpen' = if (ui == "waiting") false else hubOpen,
    shown' = shown, file' = file, link' = link, listed' = listed,
    restarts' = restarts, retried' = retried,
  }
  action StartOrWaitFails = failWith(true)

  // You type yes on the computer: the hub lists the phone, the phone saves its file,
  // and the page loads again.
  action Yes = all {
    ui == "waiting", hubOpen,
    listed' = true, hubOpen' = false, file' = true,
    retried' = (retried or failed),
    ui' = "idle", shown' = false, running' = 0,
    link' = link, failed' = failed, restarts' = restarts,
  }

  // keep_up and the first connect: a session needs a listed key.
  action LinkUp = all {
    file, listed, link == "down",
    link' = "up",
    ui' = ui, shown' = shown, running' = running, file' = file, hubOpen' = hubOpen,
    listed' = listed, failed' = failed, restarts' = restarts, retried' = retried,
  }
  action LinkDrops = all {
    link == "up",
    link' = "down",
    ui' = ui, shown' = shown, running' = running, file' = file, hubOpen' = hubOpen,
    listed' = listed, failed' = failed, restarts' = restarts, retried' = retried,
  }
  // sb devices remove on the computer: the hub ends the session.
  action Remove = all {
    listed,
    listed' = false, link' = "down",
    ui' = ui, shown' = shown, running' = running, file' = file, hubOpen' = hubOpen,
    failed' = failed, restarts' = restarts, retried' = retried,
  }
  // Unpair on the You screen: delete the file, end the link, load the page again.
  action unpairWith(reload: bool): bool = all {
    file,
    file' = false, link' = "down",
    if (reload) reloadPage(false) else all { ui' = ui, shown' = shown, running' = running },
    hubOpen' = hubOpen, listed' = listed, failed' = failed, restarts' = restarts, retried' = retried,
  }
  action Unpair = unpairWith(true)

  action Restart = all {
    restarts < 3,
    reloadPage(file),
    restarts' = restarts + 1, failed' = false, link' = "down",
    file' = file, hubOpen' = hubOpen, listed' = listed, retried' = retried,
  }

  action stepWith(tap: bool, back: bool, unpairReload: bool): bool = any {
    RunSbPair, tapWith(tap), Scan, ScanFails, ScanGives, StartOk, failWith(back), Yes,
    LinkUp, LinkDrops, Remove, unpairWith(unpairReload), Restart,
  }
  action step = stepWith(true, true, true)
  // The old steps, one check off each.
  action stepNoGuard = stepWith(false, true, true)        // a tap while busy starts again
  action stepStuckAfterFail = stepWith(true, false, true) // a failure leaves step 2 up
  action stepUnpairNoReload = stepWith(true, true, false) // Unpair leaves the screens up

  // One attempt at a time.
  val OneAttempt = running <= 1
  // The link is up only for a phone the hub lists, with its pairing saved.
  val LinkNeedsPair = link == "up" implies (file and listed)
  // No dead end: with no pairing and nothing running, the pairing screen shows and
  // can start an attempt. A failure never needs a restart.
  val NoDeadEnd = (not(file) and running == 0 and ui != "scanning") implies (shown and ui == "idle")
  // A busy screen has its attempt running.
  val BusyRuns = (ui == "starting" or ui == "waiting") implies running == 1
  val Always = OneAttempt and LinkNeedsPair and NoDeadEnd and BusyRuns

  // Witnesses: these must fail, or the runs never reach the paths they name.
  val NoPair = not(file)
  val NoRetryPair = not(retried)
  val NoLink = link != "up"
}
