//! Kids lock, the keyboard part: while it is on, the keys that leave the app
//! (Windows, Alt+Tab, Alt+Esc, Ctrl+Esc, Alt+F4) do nothing. Ctrl+Alt+Del
//! always works: Windows keeps it for itself. The hook exists only while the
//! lock is on, looks only at those keys and records nothing.

#[cfg(windows)]
mod imp {
    use std::sync::Mutex;
    use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_ESCAPE, VK_F4, VK_LWIN, VK_RWIN, VK_TAB};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    /// The hook's thread, while the lock is on.
    static THREAD: Mutex<Option<u32>> = Mutex::new(None);

    pub fn blocked(vk: u16, alt: bool, ctrl: bool) -> bool {
        matches!(vk, VK_LWIN | VK_RWIN) || (alt && matches!(vk, VK_TAB | VK_ESCAPE | VK_F4)) || (ctrl && vk == VK_ESCAPE)
    }

    unsafe extern "system" fn hook(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 {
            let k = &*(l as *const KBDLLHOOKSTRUCT);
            let ctrl = (GetAsyncKeyState(VK_CONTROL as i32) as u16 & 0x8000) != 0;
            if blocked(k.vkCode as u16, k.flags & LLKHF_ALTDOWN != 0, ctrl) {
                return 1;
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, w, l)
    }

    pub fn set(on: bool) {
        let mut thread = THREAD.lock().unwrap();
        match (on, *thread) {
            (true, None) => {
                let (tx, rx) = std::sync::mpsc::channel();
                std::thread::spawn(move || unsafe {
                    let mut msg: MSG = std::mem::zeroed();
                    // Creates this thread's message queue before its id is shared.
                    PeekMessageW(&mut msg, std::ptr::null_mut(), WM_USER, WM_USER, PM_NOREMOVE);
                    let h = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), GetModuleHandleW(std::ptr::null()), 0);
                    let _ = tx.send((!h.is_null()).then(|| GetCurrentThreadId()));
                    if h.is_null() {
                        return;
                    }
                    while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {}
                    UnhookWindowsHookEx(h);
                });
                *thread = rx.recv().ok().flatten();
            }
            (false, Some(id)) => {
                unsafe { PostThreadMessageW(id, WM_QUIT, 0, 0) };
                *thread = None;
            }
            _ => {}
        }
    }
}

#[cfg(windows)]
pub use imp::*;
#[cfg(not(windows))]
pub fn set(_on: bool) {}
