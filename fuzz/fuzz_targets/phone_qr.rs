//! The phone reads the QR code's text from the camera. Any text gives a pairing
//! code or an error, and a code it accepts writes back to the same code.
#![no_main]
use libfuzzer_sys::fuzz_target;
use switchboard_core::phone::parse_qr;

fuzz_target!(|data: &[u8]| {
    let Ok(text) = std::str::from_utf8(data) else { return };
    if let Ok(q) = parse_qr(text) {
        assert_eq!(q.hub_key.len(), session::KEY);
        let again = format!("SWITCHBOARD1 {} {} {} {}", session::hex(&q.hub_key), session::hex(&q.secret), q.pair_at, q.hub_at);
        assert_eq!(parse_qr(&again), Ok(q));
    }
});
