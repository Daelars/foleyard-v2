//! Process counters: CPU time (user + system) and peak resident set size.

#[derive(Clone, Copy, Default)]
pub struct ProcCounters {
    pub cpu_ms: f64,
    pub rss_mib: f64,
}

#[cfg(windows)]
mod imp {
    use super::ProcCounters;

    #[repr(C)]
    #[derive(Default)]
    struct FileTime {
        low: u32,
        high: u32,
    }

    #[repr(C)]
    struct ProcessMemoryCounters {
        cb: u32,
        page_fault_count: u32,
        peak_working_set_size: usize,
        working_set_size: usize,
        quota_peak_paged_pool_usage: usize,
        quota_paged_pool_usage: usize,
        quota_peak_non_paged_pool_usage: usize,
        quota_non_paged_pool_usage: usize,
        pagefile_usage: usize,
        peak_pagefile_usage: usize,
    }

    impl Default for ProcessMemoryCounters {
        fn default() -> Self {
            // The struct is plain-old-data; zeroed is a valid empty measurement.
            unsafe { std::mem::zeroed() }
        }
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> isize;
        fn GetProcessTimes(
            handle: isize,
            creation: *mut FileTime,
            exit: *mut FileTime,
            kernel: *mut FileTime,
            user: *mut FileTime,
        ) -> i32;
        fn K32GetProcessMemoryInfo(
            process: isize,
            counters: *mut ProcessMemoryCounters,
            cb: u32,
        ) -> i32;
    }

    fn filetime_to_u64(time: &FileTime) -> u64 {
        ((time.high as u64) << 32) | time.low as u64
    }

    pub fn read() -> ProcCounters {
        let mut counters = ProcCounters::default();
        unsafe {
            let process = GetCurrentProcess();
            let mut creation = FileTime::default();
            let mut exit = FileTime::default();
            let mut kernel = FileTime::default();
            let mut user = FileTime::default();
            if GetProcessTimes(
                process,
                &mut creation,
                &mut exit,
                &mut kernel,
                &mut user,
            ) != 0
            {
                let ticks = filetime_to_u64(&kernel) + filetime_to_u64(&user);
                counters.cpu_ms = ticks as f64 / 10_000.0;
            }

            let mut memory = ProcessMemoryCounters::default();
            memory.cb = std::mem::size_of::<ProcessMemoryCounters>() as u32;
            if K32GetProcessMemoryInfo(process, &mut memory, memory.cb) != 0 {
                counters.rss_mib = memory.peak_working_set_size as f64 / (1024.0 * 1024.0);
            }
        }
        counters
    }
}

#[cfg(unix)]
mod imp {
    use super::ProcCounters;

    #[repr(C)]
    struct TimeVal {
        tv_sec: i64,
        tv_usec: i64,
    }

    #[repr(C)]
    struct RUsage {
        ru_utime: TimeVal,
        ru_stime: TimeVal,
        rest: [i64; 14],
    }

    extern "C" {
        fn getrusage(who: i32, usage: *mut RUsage) -> i32;
    }

    const RUSAGE_SELF: i32 = 0;

    pub fn read() -> ProcCounters {
        let mut counters = ProcCounters::default();
        unsafe {
            let mut usage: RUsage = std::mem::zeroed();
            if getrusage(RUSAGE_SELF, &mut usage) == 0 {
                let user = usage.ru_utime.tv_sec as f64 * 1000.0
                    + usage.ru_utime.tv_usec as f64 / 1000.0;
                let system = usage.ru_stime.tv_sec as f64 * 1000.0
                    + usage.ru_stime.tv_usec as f64 / 1000.0;
                counters.cpu_ms = user + system;
            }
        }
        if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
            for line in status.lines() {
                if let Some(rest) = line.strip_prefix("VmHWM:") {
                    if let Some(kib) = rest
                        .split_whitespace()
                        .next()
                        .and_then(|value| value.parse::<f64>().ok())
                    {
                        counters.rss_mib = kib / 1024.0;
                    }
                }
            }
        }
        counters
    }
}

#[cfg(not(any(windows, unix)))]
mod imp {
    use super::ProcCounters;

    pub fn read() -> ProcCounters {
        ProcCounters::default()
    }
}

pub fn read() -> ProcCounters {
    imp::read()
}
