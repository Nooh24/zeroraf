//! Optional performance overlay: CPU and RAM via sysinfo, GPU via the
//! Windows "GPU Engine" performance counters (sum of 3D engine utilisation,
//! which matches Task Manager's GPU column).

use crate::models::PerfStats;
use std::sync::Mutex;
use sysinfo::{CpuRefreshKind, MemoryRefreshKind, RefreshKind, System};

pub struct Perf {
    sys: System,
    gpu: Option<GpuCounter>,
}

impl Perf {
    pub fn new() -> Self {
        let sys = System::new_with_specifics(
            RefreshKind::new()
                .with_cpu(CpuRefreshKind::new().with_cpu_usage())
                .with_memory(MemoryRefreshKind::new().with_ram()),
        );
        Perf { sys, gpu: GpuCounter::new() }
    }

    pub fn sample(&mut self) -> PerfStats {
        self.sys.refresh_cpu_usage();
        self.sys.refresh_memory();
        PerfStats {
            cpu: self.sys.global_cpu_usage(),
            gpu: self.gpu.as_mut().and_then(|g| g.sample()),
            ram_used: self.sys.used_memory(),
            ram_total: self.sys.total_memory(),
        }
    }
}

pub type PerfState = Mutex<Option<Perf>>;

#[cfg(windows)]
struct GpuCounter {
    query: isize,
    counter: isize,
}

// PDH handles are plain opaque values used from one thread at a time (behind a Mutex).
#[cfg(windows)]
unsafe impl Send for GpuCounter {}

#[cfg(windows)]
impl GpuCounter {
    fn new() -> Option<Self> {
        use windows_sys::Win32::System::Performance::*;
        unsafe {
            let mut query = std::mem::zeroed();
            if PdhOpenQueryW(std::ptr::null(), 0, &mut query) != 0 {
                return None;
            }
            let path: Vec<u16> = r"\GPU Engine(*engtype_3D)\Utilization Percentage"
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();
            let mut counter = std::mem::zeroed();
            if PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut counter) != 0 {
                PdhCloseQuery(query);
                return None;
            }
            PdhCollectQueryData(query);
            Some(GpuCounter { query: query as isize, counter: counter as isize })
        }
    }

    fn sample(&mut self) -> Option<f32> {
        use windows_sys::Win32::System::Performance::*;
        unsafe {
            let query = self.query as _;
            let counter = self.counter as _;
            if PdhCollectQueryData(query) != 0 {
                return None;
            }
            let mut size: u32 = 0;
            let mut count: u32 = 0;
            let r = PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, std::ptr::null_mut());
            if r as u32 != 0x8000_07D2 || size == 0 {
                // PDH_MORE_DATA is expected here.
                return None;
            }
            let mut buf: Vec<u8> = vec![0; size as usize];
            let items = buf.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W;
            if PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, items) != 0 {
                return None;
            }
            let slice = std::slice::from_raw_parts(items, count as usize);
            let total: f64 = slice.iter().map(|i| i.FmtValue.Anonymous.doubleValue).filter(|v| v.is_finite()).sum();
            Some(total.clamp(0.0, 100.0) as f32)
        }
    }
}

#[cfg(windows)]
impl Drop for GpuCounter {
    fn drop(&mut self) {
        unsafe { windows_sys::Win32::System::Performance::PdhCloseQuery(self.query as _) };
    }
}

#[cfg(not(windows))]
struct GpuCounter;
#[cfg(not(windows))]
impl GpuCounter {
    fn new() -> Option<Self> {
        None
    }
    fn sample(&mut self) -> Option<f32> {
        None
    }
}
