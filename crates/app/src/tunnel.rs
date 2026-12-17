//! Links to web pages of the machine the window shows (SPEC 43.3), such as Dora in
//! a Kurtosis enclave. On this computer a port is a link as it is. On the server, an
//! `ssh -L` tunnel brings it here: one tunnel for each port, kept until the app quits.

use std::collections::HashMap;
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

type Res<T> = Result<T, String>;

/// How long ssh gets to open a tunnel.
const OPEN_WAIT: Duration = Duration::from_secs(8);

/// Each tunnel by host and port there: the port here and its ssh.
type Tunnels = Mutex<HashMap<(String, u16), (u16, Child)>>;

fn tunnels() -> &'static Tunnels {
    static T: OnceLock<Tunnels> = OnceLock::new();
    T.get_or_init(Default::default)
}

/// The link of `port` on this computer.
pub fn local(port: u16) -> String {
    format!("http://127.0.0.1:{port}")
}

/// True for a link to a web page of this computer: the only kind a web window opens.
pub fn is_local_link(url: &str) -> bool {
    let rest = url.strip_prefix("http://127.0.0.1:").or_else(|| url.strip_prefix("http://localhost:"));
    let Some(rest) = rest else { return false };
    let port: String = rest.chars().take_while(char::is_ascii_digit).collect();
    let after = &rest[port.len()..];
    port.parse::<u16>().is_ok_and(|p| p > 0) && (after.is_empty() || after.starts_with('/') || after.starts_with('?') || after.starts_with('#'))
}

/// A host as ssh takes it: no word that reads as a flag.
fn check_host(host: &str) -> Res<()> {
    let plain = host.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '@' | ':'));
    if host.is_empty() || host.starts_with('-') || !plain {
        return Err(format!("{host} is not a host for a tunnel"));
    }
    Ok(())
}

fn free_port() -> Res<u16> {
    let l = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    l.local_addr().map(|a| a.port()).map_err(|e| e.to_string())
}

fn answers(port: u16) -> bool {
    TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(200)).is_ok()
}

/// The ssh command of one tunnel. With `ExitOnForwardFailure` a port that is taken
/// ends ssh, and the wait below gives its reason.
pub fn ssh_args(host: &str, here: u16, there: u16) -> Vec<String> {
    [
        "-N",
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "ExitOnForwardFailure=yes",
        "-o",
        "ServerAliveInterval=15",
        "-L",
    ]
    .iter()
    .map(|s| s.to_string())
    .chain([format!("127.0.0.1:{here}:127.0.0.1:{there}"), host.to_owned()])
    .collect()
}

/// The link of `port` on `host`, through a tunnel. A live tunnel is used again.
pub fn remote(host: &str, port: u16) -> Res<String> {
    check_host(host)?;
    let key = (host.to_owned(), port);
    let mut map = tunnels().lock().unwrap();
    if let Some((here, child)) = map.get_mut(&key) {
        if matches!(child.try_wait(), Ok(None)) && answers(*here) {
            return Ok(local(*here));
        }
        let _ = child.kill();
        let _ = child.wait();
        map.remove(&key);
    }
    let here = free_port()?;
    let mut child = Command::new("ssh")
        .args(ssh_args(host, here, port))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("ssh didn't start: {e}"))?;
    let end = Instant::now() + OPEN_WAIT;
    while Instant::now() < end {
        if answers(here) {
            tracing::info!(target: "sb::app", %host, port, here, "tunnel open");
            map.insert(key, (here, child));
            return Ok(local(here));
        }
        if let Ok(Some(_)) = child.try_wait() {
            let mut why = String::new();
            if let Some(mut e) = child.stderr.take() {
                use std::io::Read;
                let _ = e.read_to_string(&mut why);
            }
            return Err(format!("The tunnel to {host} failed: {}", why.trim()));
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
    Err(format!("The tunnel to {host} didn't open in {} s.", OPEN_WAIT.as_secs()))
}

/// Ends every tunnel, when the app quits.
pub fn close_all() {
    for (_, (_, mut child)) in tunnels().lock().unwrap().drain() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_links_to_a_port_of_this_computer_open_in_a_web_window() {
        assert!(is_local_link("http://127.0.0.1:32804"));
        assert!(is_local_link("http://127.0.0.1:32804/slots?x=1"));
        assert!(is_local_link("http://localhost:8080/"));
        assert!(!is_local_link("http://127.0.0.1:0/"));
        assert!(!is_local_link("http://127.0.0.1:99999/"));
        assert!(!is_local_link("http://127.0.0.1:80@evil.com/"));
        assert!(!is_local_link("http://127.0.0.1.evil.com:80/"));
        assert!(!is_local_link("https://example.com/"));
        assert!(!is_local_link("file:///etc/passwd"));
    }

    #[test]
    fn a_tunnel_forwards_one_local_port_to_the_same_port_there() {
        let a = ssh_args("me@box", 41000, 32804);

        assert_eq!(a.last().unwrap(), "me@box");
        assert_eq!(a[a.len() - 2], "127.0.0.1:41000:127.0.0.1:32804");
        assert!(a.contains(&"ExitOnForwardFailure=yes".to_string()) && a.contains(&"-N".to_string()));
        assert!(check_host("-oProxyCommand=x").is_err());
        assert!(check_host("me@box name").is_err());
        assert!(check_host("me@box").is_ok());
    }
}
