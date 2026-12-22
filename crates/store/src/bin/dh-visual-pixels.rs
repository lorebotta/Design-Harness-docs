//! Offline A14 helper; no project, filesystem path or egress.
//! Frame: "DHP1" || width:u32be || height:u32be || complete PNG on stdin.
use std::io::{self, Read};

const MAX_PNG: usize = 12 * 1024 * 1024;
const SCHEMA: &str = "dh-visual-pixels/1";

fn receipt(frame: &[u8]) -> Result<serde_json::Value, &'static str> {
    if frame.len() <= 12 || frame.len() > MAX_PNG + 12 || &frame[..4] != b"DHP1" {
        return Err("INVALID_PIXEL_FRAME");
    }
    let width = u32::from_be_bytes(frame[4..8].try_into().unwrap());
    let height = u32::from_be_bytes(frame[8..12].try_into().unwrap());
    if !matches!((width, height), (320, 720) | (390, 844) | (1440, 900)) {
        return Err("UNKNOWN_VIEWPORT");
    }
    let png = &frame[12..];
    let pixels =
        design_harness_store::Store::studio_opaque_capture_pixel_digest(png, (width, height))
            .map_err(|_| "INVALID_CAPTURE")?;
    Ok(
        serde_json::json!({"schema":SCHEMA, "width":width, "height":height,
        "encoded_sha256":design_harness_core::digest(png),"rgba_sha256":pixels,"alpha":"opaque"}),
    )
}

fn main() {
    let mut frame = Vec::new();
    if std::env::args_os().count() != 1
        || io::stdin()
            .lock()
            .take((MAX_PNG + 13) as u64)
            .read_to_end(&mut frame)
            .is_err()
    {
        std::process::exit(2);
    }
    match receipt(&frame) {
        Ok(value) => println!("{value}"),
        Err(code) => {
            eprintln!("{code}");
            std::process::exit(2);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(rgb: bool, value: u8) -> Vec<u8> {
        let mut frame = [
            b"DHP1".as_slice(),
            &320u32.to_be_bytes(),
            &720u32.to_be_bytes(),
        ]
        .concat();
        let mut bytes = vec![];
        {
            let mut enc = png::Encoder::new(&mut bytes, 320, 720);
            enc.set_color(if rgb {
                png::ColorType::Rgb
            } else {
                png::ColorType::Grayscale
            });
            enc.set_depth(png::BitDepth::Eight);
            enc.write_header()
                .unwrap()
                .write_image_data(&vec![value; 320 * 720 * (if rgb { 3 } else { 1 })])
                .unwrap();
        }
        frame.extend(bytes);
        frame
    }
    #[test]
    fn canonical_decoding_not_container_equality() {
        let a = receipt(&fixture(false, 40)).unwrap();
        let b = receipt(&fixture(true, 40)).unwrap();
        assert_ne!(a["encoded_sha256"], b["encoded_sha256"]);
        assert_eq!(a["rgba_sha256"], b["rgba_sha256"]);
        assert_ne!(
            a["rgba_sha256"],
            receipt(&fixture(true, 41)).unwrap()["rgba_sha256"]
        );
    }
    #[test]
    fn actual_samples_not_just_header_decide_opacity() {
        for alpha in [0u8, 24, 254, 255] {
            let mut frame = [
                b"DHP1".as_slice(),
                &320u32.to_be_bytes(),
                &720u32.to_be_bytes(),
            ]
            .concat();
            let mut buf = vec![];
            {
                let mut enc = png::Encoder::new(&mut buf, 320, 720);
                enc.set_color(png::ColorType::GrayscaleAlpha);
                enc.set_depth(png::BitDepth::Eight);
                let mut samples = vec![255; 320 * 720 * 2];
                samples[1] = alpha;
                enc.write_header()
                    .unwrap()
                    .write_image_data(&samples)
                    .unwrap();
            }
            assert!(
                design_harness_store::Store::studio_capture_pixel_digest(&buf, (320, 720)).is_ok()
            );
            frame.extend(buf);
            assert_eq!(receipt(&frame).is_ok(), alpha == 255);
        }
    }
    #[test]
    fn original_sixteen_bit_alpha_is_never_certified_after_quantization() {
        for alpha in [0xfffeu16, 0xffff] {
            let mut frame = [
                b"DHP1".as_slice(),
                &320u32.to_be_bytes(),
                &720u32.to_be_bytes(),
            ]
            .concat();
            let mut buf = vec![];
            {
                let mut enc = png::Encoder::new(&mut buf, 320, 720);
                enc.set_color(png::ColorType::GrayscaleAlpha);
                enc.set_depth(png::BitDepth::Sixteen);
                let mut samples = vec![255; 320 * 720 * 4];
                samples[2..4].copy_from_slice(&alpha.to_be_bytes());
                enc.write_header()
                    .unwrap()
                    .write_image_data(&samples)
                    .unwrap();
            }
            assert!(
                design_harness_store::Store::studio_capture_pixel_digest(&buf, (320, 720)).is_ok()
            );
            frame.extend(buf);
            assert!(receipt(&frame).is_err());
        }
    }
    #[test]
    fn malformed_frame_or_image_is_not_evidence() {
        assert!(receipt(b"DHP1").is_err());
        let mut bad = fixture(false, 40);
        bad[11] = 33;
        assert!(receipt(&bad).is_err());
        bad.truncate(20);
        assert!(receipt(&bad).is_err());
    }
}
