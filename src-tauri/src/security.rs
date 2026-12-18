use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::ptr;

#[repr(C)]
struct DataBlob {
    cb_data: u32,
    pb_data: *mut u8,
}

#[cfg(target_os = "windows")]
#[link(name = "crypt32")]
extern "system" {
    fn CryptProtectData(
        p_data_in: *const DataBlob,
        sz_data_descr: *const u16,
        p_optional_entropy: *const DataBlob,
        pv_reserved: *mut std::ffi::c_void,
        p_prompt_struct: *mut std::ffi::c_void,
        dw_flags: u32,
        p_data_out: *mut DataBlob,
    ) -> i32;

    fn CryptUnprotectData(
        p_data_in: *const DataBlob,
        ppsz_data_descr: *mut *mut u16,
        p_optional_entropy: *const DataBlob,
        pv_reserved: *mut std::ffi::c_void,
        p_prompt_struct: *mut std::ffi::c_void,
        dw_flags: u32,
        p_data_out: *mut DataBlob,
    ) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(h_mem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
}

/// Decrypt a Windows DPAPI (CryptUnprotectData) encrypted byte slice under the current Windows user.
pub fn dpapi_decrypt(encrypted: &[u8]) -> Result<Vec<u8>, String> {
    if encrypted.is_empty() {
        return Err("Empty encrypted buffer".to_string());
    }
    #[cfg(target_os = "windows")]
    unsafe {
        let mut in_blob = DataBlob {
            cb_data: encrypted.len() as u32,
            pb_data: encrypted.as_ptr() as *mut u8,
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        let ok = CryptUnprotectData(
            &mut in_blob,
            ptr::null_mut(),
            ptr::null(),
            ptr::null_mut(),
            ptr::null_mut(),
            0,
            &mut out_blob,
        );
        if ok == 0 || out_blob.pb_data.is_null() {
            return Err("Windows DPAPI CryptUnprotectData failed".to_string());
        }
        let slice = std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize);
        let result = slice.to_vec();
        LocalFree(out_blob.pb_data as *mut std::ffi::c_void);
        Ok(result)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("DPAPI is only supported on Windows".to_string())
    }
}

/// Encrypt a byte slice using Windows DPAPI (CryptProtectData) bound to the current Windows user.
pub fn dpapi_encrypt(plain: &[u8]) -> Result<Vec<u8>, String> {
    #[cfg(target_os = "windows")]
    unsafe {
        let mut in_blob = DataBlob {
            cb_data: plain.len() as u32,
            pb_data: plain.as_ptr() as *mut u8,
        };
        let mut out_blob = DataBlob {
            cb_data: 0,
            pb_data: ptr::null_mut(),
        };
        let ok = CryptProtectData(
            &mut in_blob,
            ptr::null(),
            ptr::null(),
            ptr::null_mut(),
            ptr::null_mut(),
            0,
            &mut out_blob,
        );
        if ok == 0 || out_blob.pb_data.is_null() {
            return Err("Windows DPAPI CryptProtectData failed".to_string());
        }
        let slice = std::slice::from_raw_parts(out_blob.pb_data, out_blob.cb_data as usize);
        let result = slice.to_vec();
        LocalFree(out_blob.pb_data as *mut std::ffi::c_void);
        Ok(result)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(plain.to_vec())
    }
}

/// Store encrypted platform credentials in a DPAPI-protected vault file inside the app data directory.
pub fn save_platform_credentials(
    vault_path: &Path,
    platform_id: &str,
    creds: &HashMap<String, String>,
) -> Result<(), String> {
    let mut all_creds = load_all_credentials(vault_path).unwrap_or_default();
    // Never store plaintext passwords
    let mut sanitized = HashMap::new();
    for (k, v) in creds {
        if k.to_lowercase() != "password" {
            sanitized.insert(k.clone(), v.clone());
        }
    }
    all_creds.insert(platform_id.to_string(), sanitized);
    let json_bytes = serde_json::to_vec(&all_creds).map_err(|e| e.to_string())?;
    let encrypted = dpapi_encrypt(&json_bytes)?;
    fs::write(vault_path, encrypted).map_err(|e| e.to_string())
}

pub fn remove_platform_credentials(vault_path: &Path, platform_id: &str) -> Result<(), String> {
    if !vault_path.exists() {
        return Ok(());
    }
    let mut all_creds = load_all_credentials(vault_path).unwrap_or_default();
    all_creds.remove(platform_id);
    let json_bytes = serde_json::to_vec(&all_creds).map_err(|e| e.to_string())?;
    let encrypted = dpapi_encrypt(&json_bytes)?;
    fs::write(vault_path, encrypted).map_err(|e| e.to_string())
}

pub fn load_all_credentials(
    vault_path: &Path,
) -> Result<HashMap<String, HashMap<String, String>>, String> {
    if !vault_path.exists() {
        return Ok(HashMap::new());
    }
    let encrypted = fs::read(vault_path).map_err(|e| e.to_string())?;
    let decrypted = dpapi_decrypt(&encrypted)?;
    serde_json::from_slice(&decrypted).map_err(|e| e.to_string())
}

/// Configure or remove the optional launch-at-Windows-startup registry entry.
pub fn set_windows_startup_enabled(enabled: bool, exe_path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        let reg_key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        if enabled {
            let val = format!("\"{}\"", exe_path.display());
            let status = Command::new("reg")
                .args([
                    "add",
                    reg_key,
                    "/v",
                    "UniversalGameLibrary",
                    "/t",
                    "REG_SZ",
                    "/d",
                    &val,
                    "/f",
                ])
                .status()
                .map_err(|e| e.to_string())?;
            if !status.success() {
                return Err("Failed to add Windows startup registry key".to_string());
            }
        } else {
            let _ = Command::new("reg")
                .args(["delete", reg_key, "/v", "UniversalGameLibrary", "/f"])
                .status();
        }
    }
    Ok(())
}
