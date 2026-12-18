#![allow(non_snake_case)]

use std::ffi::{c_void, CString};
use std::path::PathBuf;
use std::ptr;
use std::sync::OnceLock;
use std::time::Duration;

mod ori_il2cpp_runtime;

#[link(name = "kernel32")]
extern "system" {
    fn DisableThreadLibraryCalls(hLibModule: *mut c_void) -> i32;
    fn CreateThread(
        lpThreadAttributes: *const c_void,
        dwStackSize: usize,
        lpStartAddress: extern "system" fn(*mut c_void) -> u32,
        lpParameter: *mut c_void,
        dwCreationFlags: u32,
        lpThreadId: *mut u32,
    ) -> *mut c_void;
    fn CloseHandle(hObject: *mut c_void) -> i32;
    fn GetSystemDirectoryW(lpBuffer: *mut u16, uSize: u32) -> u32;
    fn GetModuleFileNameW(hModule: *mut c_void, lpFilename: *mut u16, nSize: u32) -> u32;
    fn GetModuleHandleW(lpModuleName: *const u16) -> *mut c_void;
    fn LoadLibraryW(lpLibFileName: *const u16) -> *mut c_void;
    fn GetProcAddress(hModule: *mut c_void, lpProcName: *const u8) -> *const c_void;
}

static SYS_WINHTTP: OnceLock<usize> = OnceLock::new();

fn get_system_winhttp() -> *mut c_void {
    let handle_val = *SYS_WINHTTP.get_or_init(|| unsafe {
        let mut buf = [0u16; 520];
        let len = GetSystemDirectoryW(buf.as_mut_ptr(), 500) as usize;
        if len == 0 {
            return 0;
        }
        let mut path = String::from_utf16_lossy(&buf[..len]);
        if !path.ends_with('\\') {
            path.push('\\');
        }
        path.push_str("winhttp.dll");
        let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
        LoadLibraryW(wide.as_ptr()) as usize
    });
    handle_val as *mut c_void
}

unsafe fn resolve_sys_proc(name_nul: &[u8]) -> *const c_void {
    let h = get_system_winhttp();
    if h.is_null() {
        return ptr::null();
    }
    GetProcAddress(h, name_nul.as_ptr())
}

// ============================================================================
// TRANSPARENT SYSTEM32\WINHTTP.DLL FORWARDERS (PRESERVES ALL GAME NETWORKING)
// ============================================================================

#[no_mangle]
pub unsafe extern "system" fn WinHttpGetIEProxyConfigForCurrentUser(pProxyConfig: *mut c_void) -> i32 {
    let p = resolve_sys_proc(b"WinHttpGetIEProxyConfigForCurrentUser\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void) -> i32 = std::mem::transmute(p);
    f(pProxyConfig)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpOpen(
    pszAgentW: *const u16,
    dwAccessType: u32,
    pszProxyW: *const u16,
    pszProxyBypassW: *const u16,
    dwFlags: u32,
) -> *mut c_void {
    let p = resolve_sys_proc(b"WinHttpOpen\0");
    if p.is_null() {
        return ptr::null_mut();
    }
    let f: unsafe extern "system" fn(*const u16, u32, *const u16, *const u16, u32) -> *mut c_void =
        std::mem::transmute(p);
    f(pszAgentW, dwAccessType, pszProxyW, pszProxyBypassW, dwFlags)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpCloseHandle(hInternet: *mut c_void) -> i32 {
    let p = resolve_sys_proc(b"WinHttpCloseHandle\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void) -> i32 = std::mem::transmute(p);
    f(hInternet)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpConnect(
    hSession: *mut c_void,
    pswzServerName: *const u16,
    nServerPort: u16,
    dwReserved: u32,
) -> *mut c_void {
    let p = resolve_sys_proc(b"WinHttpConnect\0");
    if p.is_null() {
        return ptr::null_mut();
    }
    let f: unsafe extern "system" fn(*mut c_void, *const u16, u16, u32) -> *mut c_void =
        std::mem::transmute(p);
    f(hSession, pswzServerName, nServerPort, dwReserved)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpOpenRequest(
    hConnect: *mut c_void,
    pwszVerb: *const u16,
    pwszObjectName: *const u16,
    pwszVersion: *const u16,
    pwszReferrer: *const u16,
    ppwszAcceptTypes: *const *const u16,
    dwFlags: u32,
) -> *mut c_void {
    let p = resolve_sys_proc(b"WinHttpOpenRequest\0");
    if p.is_null() {
        return ptr::null_mut();
    }
    let f: unsafe extern "system" fn(
        *mut c_void,
        *const u16,
        *const u16,
        *const u16,
        *const u16,
        *const *const u16,
        u32,
    ) -> *mut c_void = std::mem::transmute(p);
    f(
        hConnect,
        pwszVerb,
        pwszObjectName,
        pwszVersion,
        pwszReferrer,
        ppwszAcceptTypes,
        dwFlags,
    )
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpSendRequest(
    hRequest: *mut c_void,
    lpszHeaders: *const u16,
    dwHeadersLength: u32,
    lpOptional: *const c_void,
    dwOptionalLength: u32,
    dwTotalLength: u32,
    dwContext: usize,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpSendRequest\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(
        *mut c_void,
        *const u16,
        u32,
        *const c_void,
        u32,
        u32,
        usize,
    ) -> i32 = std::mem::transmute(p);
    f(
        hRequest,
        lpszHeaders,
        dwHeadersLength,
        lpOptional,
        dwOptionalLength,
        dwTotalLength,
        dwContext,
    )
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpReceiveResponse(
    hRequest: *mut c_void,
    lpReserved: *mut c_void,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpReceiveResponse\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, *mut c_void) -> i32 = std::mem::transmute(p);
    f(hRequest, lpReserved)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpQueryDataAvailable(
    hRequest: *mut c_void,
    lpdwNumberOfBytesAvailable: *mut u32,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpQueryDataAvailable\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32 = std::mem::transmute(p);
    f(hRequest, lpdwNumberOfBytesAvailable)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpReadData(
    hRequest: *mut c_void,
    lpBuffer: *mut c_void,
    dwNumberOfBytesToRead: u32,
    lpdwNumberOfBytesRead: *mut u32,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpReadData\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, *mut c_void, u32, *mut u32) -> i32 =
        std::mem::transmute(p);
    f(hRequest, lpBuffer, dwNumberOfBytesToRead, lpdwNumberOfBytesRead)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpWriteData(
    hRequest: *mut c_void,
    lpBuffer: *const c_void,
    dwNumberOfBytesToWrite: u32,
    lpdwNumberOfBytesWritten: *mut u32,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpWriteData\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, *const c_void, u32, *mut u32) -> i32 =
        std::mem::transmute(p);
    f(
        hRequest,
        lpBuffer,
        dwNumberOfBytesToWrite,
        lpdwNumberOfBytesWritten,
    )
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpQueryHeaders(
    hRequest: *mut c_void,
    dwInfoLevel: u32,
    pwszName: *const u16,
    lpBuffer: *mut c_void,
    lpdwBufferLength: *mut u32,
    lpdwIndex: *mut u32,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpQueryHeaders\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(
        *mut c_void,
        u32,
        *const u16,
        *mut c_void,
        *mut u32,
        *mut u32,
    ) -> i32 = std::mem::transmute(p);
    f(hRequest, dwInfoLevel, pwszName, lpBuffer, lpdwBufferLength, lpdwIndex)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpSetOption(
    hInternet: *mut c_void,
    dwOption: u32,
    lpBuffer: *const c_void,
    dwBufferLength: u32,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpSetOption\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, u32, *const c_void, u32) -> i32 =
        std::mem::transmute(p);
    f(hInternet, dwOption, lpBuffer, dwBufferLength)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpQueryOption(
    hInternet: *mut c_void,
    dwOption: u32,
    lpBuffer: *mut c_void,
    lpdwBufferLength: *mut u32,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpQueryOption\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, u32, *mut c_void, *mut u32) -> i32 =
        std::mem::transmute(p);
    f(hInternet, dwOption, lpBuffer, lpdwBufferLength)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpSetTimeouts(
    hInternet: *mut c_void,
    nResolveTimeout: i32,
    nConnectTimeout: i32,
    nSendTimeout: i32,
    nReceiveTimeout: i32,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpSetTimeouts\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, i32, i32, i32, i32) -> i32 =
        std::mem::transmute(p);
    f(
        hInternet,
        nResolveTimeout,
        nConnectTimeout,
        nSendTimeout,
        nReceiveTimeout,
    )
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpGetProxyForUrl(
    hSession: *mut c_void,
    lpcwszUrl: *const u16,
    pAutoProxyOptions: *const c_void,
    pProxyInfo: *mut c_void,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpGetProxyForUrl\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, *const u16, *const c_void, *mut c_void) -> i32 =
        std::mem::transmute(p);
    f(hSession, lpcwszUrl, pAutoProxyOptions, pProxyInfo)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpCrackUrl(
    pwszUrl: *const u16,
    dwUrlLength: u32,
    dwFlags: u32,
    lpUrlComponents: *mut c_void,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpCrackUrl\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*const u16, u32, u32, *mut c_void) -> i32 =
        std::mem::transmute(p);
    f(pwszUrl, dwUrlLength, dwFlags, lpUrlComponents)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpSetStatusCallback(
    hInternet: *mut c_void,
    lpfnInternetCallback: *const c_void,
    dwNotificationFlags: u32,
    dwReserved: usize,
) -> *const c_void {
    let p = resolve_sys_proc(b"WinHttpSetStatusCallback\0");
    if p.is_null() {
        return ptr::null();
    }
    let f: unsafe extern "system" fn(*mut c_void, *const c_void, u32, usize) -> *const c_void =
        std::mem::transmute(p);
    f(hInternet, lpfnInternetCallback, dwNotificationFlags, dwReserved)
}

#[no_mangle]
pub unsafe extern "system" fn WinHttpAddRequestHeaders(
    hRequest: *mut c_void,
    lpszHeaders: *const u16,
    dwHeadersLength: u32,
    dwModifiers: u32,
) -> i32 {
    let p = resolve_sys_proc(b"WinHttpAddRequestHeaders\0");
    if p.is_null() {
        return 0;
    }
    let f: unsafe extern "system" fn(*mut c_void, *const u16, u32, u32) -> i32 =
        std::mem::transmute(p);
    f(hRequest, lpszHeaders, dwHeadersLength, dwModifiers)
}

// ============================================================================
// NON-DESTRUCTIVE UNITY MONO RUNTIME INJECTOR (ZERO ORIGINAL FILE MODIFICATION)
// ============================================================================

extern "system" fn mono_bootstrap_worker(_param: *mut c_void) -> u32 {
    unsafe {
        let mut exe_buf = [0u16; 1024];
        let len = GetModuleFileNameW(ptr::null_mut(), exe_buf.as_mut_ptr(), 1000) as usize;
        if len == 0 {
            return 0;
        }
        let exe_path = PathBuf::from(String::from_utf16_lossy(&exe_buf[..len]));
        // Never activate inside UnityCrashHandler64.exe
        if let Some(stem) = exe_path.file_stem().and_then(|s| s.to_str()) {
            if stem.to_ascii_lowercase().contains("crashhandler") {
                return 0;
            }
        }
        let Some(game_dir) = exe_path.parent() else {
            return 0;
        };
        let runtime_dll = game_dir
            .join("UGL_Arabic_Localization")
            .join("Runtime")
            .join("UGLArabicRuntime.dll");
        if !runtime_dll.is_file() {
            if game_dir.join("GameAssembly.dll").is_file()
                && game_dir
                    .join("UGL_Arabic_Localization")
                    .join("arabic_runtime_table.tsv")
                    .is_file()
            {
                ori_il2cpp_runtime::run_ori_il2cpp_worker(game_dir.to_path_buf());
            }
            return 0;
        }

        let mono_bdwgc: Vec<u16> = "mono-2.0-bdwgc.dll\0".encode_utf16().collect();
        let mono_legacy: Vec<u16> = "mono.dll\0".encode_utf16().collect();

        let mut mono_mod: *mut c_void = ptr::null_mut();
        for _ in 0..400 {
            mono_mod = GetModuleHandleW(mono_bdwgc.as_ptr());
            if mono_mod.is_null() {
                mono_mod = GetModuleHandleW(mono_legacy.as_ptr());
            }
            if !mono_mod.is_null() {
                break;
            }
            std::thread::sleep(Duration::from_millis(60));
        }
        if mono_mod.is_null() {
            return 0;
        }

        let p_get_root = GetProcAddress(mono_mod, b"mono_get_root_domain\0".as_ptr());
        let p_attach = GetProcAddress(mono_mod, b"mono_thread_attach\0".as_ptr());
        let p_detach = GetProcAddress(mono_mod, b"mono_thread_detach\0".as_ptr());
        let p_open = GetProcAddress(mono_mod, b"mono_domain_assembly_open\0".as_ptr());
        let p_get_img = GetProcAddress(mono_mod, b"mono_assembly_get_image\0".as_ptr());
        let p_from_name = GetProcAddress(mono_mod, b"mono_class_from_name\0".as_ptr());
        let p_get_method = GetProcAddress(mono_mod, b"mono_class_get_method_from_name\0".as_ptr());
        let p_invoke = GetProcAddress(mono_mod, b"mono_runtime_invoke\0".as_ptr());

        if p_get_root.is_null()
            || p_attach.is_null()
            || p_open.is_null()
            || p_get_img.is_null()
            || p_from_name.is_null()
            || p_get_method.is_null()
            || p_invoke.is_null()
        {
            return 0;
        }

        let mono_get_root_domain: unsafe extern "C" fn() -> *mut c_void =
            std::mem::transmute(p_get_root);
        let mono_thread_attach: unsafe extern "C" fn(*mut c_void) -> *mut c_void =
            std::mem::transmute(p_attach);
        let mono_domain_assembly_open: unsafe extern "C" fn(*mut c_void, *const i8) -> *mut c_void =
            std::mem::transmute(p_open);
        let mono_assembly_get_image: unsafe extern "C" fn(*mut c_void) -> *mut c_void =
            std::mem::transmute(p_get_img);
        let mono_class_from_name: unsafe extern "C" fn(
            *mut c_void,
            *const i8,
            *const i8,
        ) -> *mut c_void = std::mem::transmute(p_from_name);
        let mono_class_get_method_from_name: unsafe extern "C" fn(
            *mut c_void,
            *const i8,
            i32,
        ) -> *mut c_void = std::mem::transmute(p_get_method);
        let mono_runtime_invoke: unsafe extern "C" fn(
            *mut c_void,
            *mut c_void,
            *mut *mut c_void,
            *mut *mut c_void,
        ) -> *mut c_void = std::mem::transmute(p_invoke);

        let mut root_domain: *mut c_void = ptr::null_mut();
        for _ in 0..400 {
            root_domain = mono_get_root_domain();
            if !root_domain.is_null() {
                break;
            }
            std::thread::sleep(Duration::from_millis(60));
        }
        if root_domain.is_null() {
            return 0;
        }

        // Allow UnityEngine core assemblies to finish binding in the root domain
        std::thread::sleep(Duration::from_millis(900));

        let Ok(c_dll_path) = CString::new(runtime_dll.to_string_lossy().as_bytes()) else {
            return 0;
        };

        let attached_thread = mono_thread_attach(root_domain);
        let assembly = mono_domain_assembly_open(root_domain, c_dll_path.as_ptr());
        if !assembly.is_null() {
            let image = mono_assembly_get_image(assembly);
            if !image.is_null() {
                let klass = mono_class_from_name(
                    image,
                    b"UGLArabic\0".as_ptr() as *const i8,
                    b"UGLArabicBootstrap\0".as_ptr() as *const i8,
                );
                if !klass.is_null() {
                    let method = mono_class_get_method_from_name(
                        klass,
                        b"Initialize\0".as_ptr() as *const i8,
                        0,
                    );
                    if !method.is_null() {
                        let mut exc: *mut c_void = ptr::null_mut();
                        let _ = mono_runtime_invoke(
                            method,
                            ptr::null_mut(),
                            ptr::null_mut(),
                            &mut exc,
                        );
                    }
                }
            }
        }

        if !p_detach.is_null() && !attached_thread.is_null() {
            let mono_thread_detach: unsafe extern "C" fn(*mut c_void) =
                std::mem::transmute(p_detach);
            mono_thread_detach(attached_thread);
        }
        0
    }
}

#[no_mangle]
pub unsafe extern "system" fn DllMain(
    hinstDLL: *mut c_void,
    fdwReason: u32,
    _lpvReserved: *mut c_void,
) -> i32 {
    if fdwReason == 1 {
        // DLL_PROCESS_ATTACH
        let _ = DisableThreadLibraryCalls(hinstDLL);
        let mut tid = 0u32;
        let h_thread = CreateThread(
            ptr::null(),
            0,
            mono_bootstrap_worker,
            ptr::null_mut(),
            0,
            &mut tid,
        );
        if !h_thread.is_null() {
            let _ = CloseHandle(h_thread);
        }
    }
    1
}
