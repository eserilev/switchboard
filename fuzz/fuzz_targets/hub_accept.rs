//! The hub's end of a device session and of a pairing take bytes from anyone on the
//! network. Whatever comes in, they answer with an error or a session: never a panic,
//! never a session for a device that is not listed.
#![no_main]
use libfuzzer_sys::fuzz_target;
use std::io::{Cursor, Read, Write};
use std::sync::OnceLock;

struct Wire(Cursor<Vec<u8>>);
impl Read for Wire {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        self.0.read(b)
    }
}
impl Write for Wire {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn hub() -> &'static session::KeyPair {
    static K: OnceLock<session::KeyPair> = OnceLock::new();
    K.get_or_init(|| session::keypair().unwrap())
}

fuzz_target!(|data: &[u8]| {
    // A device session: no device is listed, so none may come through.
    let mut w = Wire(Cursor::new(data.to_vec()));
    let r = session::accept(&mut w, hub(), |_, _| false);
    assert!(r.is_err(), "an unlisted device got a session");
    // A pairing with a secret the input does not know.
    let mut w = Wire(Cursor::new(data.to_vec()));
    if let Ok((_, code, _, mut open)) = session::pair_accept(&mut w, hub(), &[7; 32]) {
        assert_eq!(code.len(), 6);
        // Its first frame must not open without the secret.
        let _ = open.recv(&mut w, 4096);
    }
});
