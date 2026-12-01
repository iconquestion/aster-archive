use aes_gcm::{
    aead::{AeadInPlace, KeyInit},
    Aes256Gcm, Nonce, Tag,
};
use std::slice;

const KEY_LEN: usize = 32;
const IV_LEN: usize = 12;
const TAG_LEN: usize = 16;

#[no_mangle]
pub extern "C" fn allocate(length: usize) -> *mut u8 {
    Box::into_raw(vec![0_u8; length].into_boxed_slice()) as *mut u8
}

#[no_mangle]
pub unsafe extern "C" fn release(pointer: *mut u8, length: usize) {
    drop(Box::from_raw(slice::from_raw_parts_mut(pointer, length)));
}

// Buffer layout: 32-byte key, 12-byte IV, 16-byte tag, then ciphertext.
// On success RustCrypto replaces the ciphertext with authenticated plaintext.
#[no_mangle]
pub unsafe extern "C" fn decrypt(pointer: *mut u8, ciphertext_len: usize) -> i32 {
    let buffer = slice::from_raw_parts_mut(pointer, KEY_LEN + IV_LEN + TAG_LEN + ciphertext_len);
    let (key, rest) = buffer.split_at_mut(KEY_LEN);
    let (iv, rest) = rest.split_at_mut(IV_LEN);
    let (tag, ciphertext) = rest.split_at_mut(TAG_LEN);
    let cipher = Aes256Gcm::new_from_slice(key).expect("fixed key length");

    i32::from(
        cipher
            .decrypt_in_place_detached(Nonce::from_slice(iv), b"", ciphertext, Tag::from_slice(tag))
            .is_ok(),
    )
}
