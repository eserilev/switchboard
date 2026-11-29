//! Frames of a session: any list of frames comes out as it went in, in order, at
//! any size (chunks of `session::CHUNK`). Bytes changed on the wire never open.
#![no_main]
use arbitrary::Arbitrary;
use libfuzzer_sys::fuzz_target;
use std::os::unix::net::UnixStream;
use std::sync::OnceLock;

#[derive(Arbitrary, Debug)]
struct Input {
    frames: Vec<Vec<u8>>,
    /// A byte to flip on the wire, as (position, mask).
    flip: Option<(u16, u8)>,
}

fn keys() -> &'static (session::KeyPair, session::KeyPair) {
    static K: OnceLock<(session::KeyPair, session::KeyPair)> = OnceLock::new();
    K.get_or_init(|| (session::keypair().unwrap(), session::keypair().unwrap()))
}

fn ends() -> (session::Sealer, session::Opener) {
    let (hub, me) = keys();
    let (mut a, mut b) = UnixStream::pair().unwrap();
    let (hk, mk) = (session::KeyPair { private: hub.private.clone(), public: hub.public.clone() }, me.public.clone());
    let t = std::thread::spawn(move || session::accept(&mut a, &hk, |_, k| k == mk.as_slice()).unwrap());
    let (seal, _) = session::connect(&mut b, me, "d1", &hub.public).unwrap();
    let (_, _, open) = t.join().unwrap();
    (seal, open)
}

fuzz_target!(|i: Input| {
    let (mut seal, mut open) = ends();
    let mut wire = vec![];
    let frames: Vec<Vec<u8>> = i.frames.into_iter().take(8).collect();
    for f in &frames {
        seal.send(&mut wire, f).unwrap();
    }
    match i.flip {
        Some((at, mask)) if mask != 0 && !wire.is_empty() => {
            let at = at as usize % wire.len();
            wire[at] ^= mask;
            let mut r = &wire[..];
            let mut got = vec![];
            while let Ok(f) = open.recv(&mut r, usize::MAX) {
                got.push(f);
            }
            // A changed byte stops the frames at or before it: no changed frame opens.
            assert!(got.len() <= frames.len());
            for (g, f) in got.iter().zip(&frames) {
                assert_eq!(g, f);
            }
        }
        _ => {
            let mut r = &wire[..];
            for f in &frames {
                assert_eq!(&open.recv(&mut r, usize::MAX).unwrap(), f);
            }
            assert!(r.is_empty());
        }
    }
});
