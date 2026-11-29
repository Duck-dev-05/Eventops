use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenCapture {
    pub display_id: String,
    pub width: u32,
    pub height: u32,
    pub captured_at: String,
    pub data_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedDisplay {
    pub id: String,
    pub order: u32,
    pub name: String,
    pub short_name: String,
    pub device_key: String,
    pub connection: String,
    pub is_primary: bool,
    pub resolution: String,
    pub refresh: u32,
    pub orientation: String,
    pub scale: u32,
    pub pos: DisplayPosition,
    pub supported_resolutions: Vec<String>,
    pub supported_refresh_rates: Vec<u32>,
    pub adjustable: bool,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct DisplayPosition {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

#[cfg(windows)]
mod windows_api {
    use super::{DetectedDisplay, DisplayPosition};
    use std::{collections::BTreeSet, ffi::c_void, mem::size_of, ptr};

    type Bool = i32;
    type Handle = *mut c_void;
    type Hdc = Handle;
    type Hgdiobj = Handle;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct BitmapInfoHeader {
        size: u32,
        width: i32,
        height: i32,
        planes: u16,
        bit_count: u16,
        compression: u32,
        size_image: u32,
        x_pels_per_meter: i32,
        y_pels_per_meter: i32,
        clr_used: u32,
        clr_important: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct BitmapInfo {
        header: BitmapInfoHeader,
        colors: [u32; 3],
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct MonitorInfoExW {
        cb_size: u32,
        monitor: Rect,
        work: Rect,
        flags: u32,
        device: [u16; 32],
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct DisplayDeviceW {
        cb: u32,
        device_name: [u16; 32],
        device_string: [u16; 128],
        state_flags: u32,
        device_id: [u16; 128],
        device_key: [u16; 128],
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct DisplayModeFields {
        position: Point,
        display_orientation: u32,
        display_fixed_output: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    union DisplayModeUnion {
        printer: [i16; 8],
        display: DisplayModeFields,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct DevModeW {
        device_name: [u16; 32],
        spec_version: u16,
        driver_version: u16,
        size: u16,
        driver_extra: u16,
        fields: u32,
        mode: DisplayModeUnion,
        color: i16,
        duplex: i16,
        y_resolution: i16,
        tt_option: i16,
        collate: i16,
        form_name: [u16; 32],
        log_pixels: u16,
        bits_per_pel: u32,
        pels_width: u32,
        pels_height: u32,
        _display_flags: u32,
        display_frequency: u32,
        icm_method: u32,
        icm_intent: u32,
        media_type: u32,
        dither_type: u32,
        reserved1: u32,
        reserved2: u32,
        panning_width: u32,
        panning_height: u32,
    }

    type MonitorCallback = unsafe extern "system" fn(Handle, Handle, *mut Rect, isize) -> Bool;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn EnumDisplayMonitors(
            hdc: Handle,
            clip: *const Rect,
            callback: Option<MonitorCallback>,
            data: isize,
        ) -> Bool;
        fn GetMonitorInfoW(monitor: Handle, info: *mut MonitorInfoExW) -> Bool;
        fn EnumDisplaySettingsW(device: *const u16, mode: u32, settings: *mut DevModeW) -> Bool;
        fn EnumDisplayDevicesW(
            device: *const u16,
            index: u32,
            display: *mut DisplayDeviceW,
            flags: u32,
        ) -> Bool;
        fn GetDC(window: Handle) -> Hdc;
        fn ReleaseDC(window: Handle, dc: Hdc) -> i32;
        fn CreateCompatibleDC(dc: Hdc) -> Hdc;
        fn CreateCompatibleBitmap(dc: Hdc, width: i32, height: i32) -> Handle;
        fn SelectObject(dc: Hdc, object: Handle) -> Handle;
        fn BitBlt(
            destination: Hdc,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            source: Hdc,
            source_x: i32,
            source_y: i32,
            operation: u32,
        ) -> Bool;
        fn GetDIBits(
            dc: Hdc,
            bitmap: Handle,
            start: u32,
            lines: u32,
            bits: *mut c_void,
            info: *mut BitmapInfo,
            usage: u32,
        ) -> i32;
        fn DeleteObject(object: Hgdiobj) -> Bool;
        fn DeleteDC(dc: Hdc) -> Bool;
    }

    #[link(name = "Shcore")]
    unsafe extern "system" {
        fn GetDpiForMonitor(
            monitor: Handle,
            dpi_type: i32,
            dpi_x: *mut u32,
            dpi_y: *mut u32,
        ) -> i32;
    }

    const ENUM_CURRENT_SETTINGS: u32 = u32::MAX;
    const MDT_EFFECTIVE_DPI: i32 = 0;
    const MONITORINFOF_PRIMARY: u32 = 1;
    const SRCCOPY: u32 = 0x00CC_0020;
    const DIB_RGB_COLORS: u32 = 0;
    const BI_RGB: u32 = 0;

    struct MonitorRecord {
        handle: Handle,
        rect: Rect,
        device: String,
        primary: bool,
    }

    unsafe extern "system" fn collect_monitor(
        monitor: Handle,
        _hdc: Handle,
        _rect: *mut Rect,
        data: isize,
    ) -> Bool {
        let monitors = unsafe { &mut *(data as *mut Vec<MonitorRecord>) };
        let mut info: MonitorInfoExW = unsafe { std::mem::zeroed() };
        info.cb_size = size_of::<MonitorInfoExW>() as u32;
        if unsafe { GetMonitorInfoW(monitor, &mut info) } == 0 {
            return 1;
        }
        monitors.push(MonitorRecord {
            handle: monitor,
            rect: info.monitor,
            device: wide_string(&info.device),
            primary: info.flags & MONITORINFOF_PRIMARY != 0,
        });
        1
    }

    fn wide_string(value: &[u16]) -> String {
        let end = value.iter().position(|c| *c == 0).unwrap_or(value.len());
        String::from_utf16_lossy(&value[..end])
    }

    fn blank_mode() -> DevModeW {
        let mut mode: DevModeW = unsafe { std::mem::zeroed() };
        mode.size = size_of::<DevModeW>() as u16;
        mode
    }

    fn friendly_name(device: &str) -> String {
        let device_wide: Vec<u16> = device.encode_utf16().chain(std::iter::once(0)).collect();
        let mut adapter: DisplayDeviceW = unsafe { std::mem::zeroed() };
        adapter.cb = size_of::<DisplayDeviceW>() as u32;
        if unsafe { EnumDisplayDevicesW(device_wide.as_ptr(), 0, &mut adapter, 0) } == 0 {
            return device.to_string();
        }
        let mut name = wide_string(&adapter.device_string);
        for index in 0..16 {
            let mut monitor: DisplayDeviceW = unsafe { std::mem::zeroed() };
            monitor.cb = size_of::<DisplayDeviceW>() as u32;
            if unsafe { EnumDisplayDevicesW(device_wide.as_ptr(), index, &mut monitor, 0) } == 0 {
                break;
            }
            if monitor.state_flags & 1 != 0 {
                let monitor_name = wide_string(&monitor.device_string);
                if !monitor_name.is_empty() && !monitor_name.eq_ignore_ascii_case("generic monitor")
                {
                    name = monitor_name;
                    break;
                }
            }
        }
        if name.is_empty() {
            device.to_string()
        } else {
            name
        }
    }

    fn dimensions(rect: Rect) -> (u32, u32) {
        (
            (rect.right - rect.left).max(0) as u32,
            (rect.bottom - rect.top).max(0) as u32,
        )
    }

    pub fn capture(display_id: &str) -> Result<super::ScreenCapture, String> {
        let mut monitors = Vec::<MonitorRecord>::new();
        let success = unsafe {
            EnumDisplayMonitors(
                ptr::null_mut(),
                ptr::null(),
                Some(collect_monitor),
                &mut monitors as *mut _ as isize,
            )
        };
        if success == 0 {
            return Err("Windows could not enumerate displays for capture.".to_string());
        }
        let monitor = monitors
            .into_iter()
            .find(|item| format!("windows:{}", item.device) == display_id)
            .ok_or_else(|| {
                "The selected monitor is no longer connected. Refresh displays and try again."
                    .to_string()
            })?;
        let (width, height) = dimensions(monitor.rect);
        if width == 0 || height == 0 || width.saturating_mul(height) > 40_000_000 {
            return Err("The selected display has an unsupported capture size.".to_string());
        }

        let screen_dc = unsafe { GetDC(ptr::null_mut()) };
        if screen_dc.is_null() {
            return Err("Windows could not open the screen for capture.".to_string());
        }
        let memory_dc = unsafe { CreateCompatibleDC(screen_dc) };
        let bitmap = if !memory_dc.is_null() {
            unsafe { CreateCompatibleBitmap(screen_dc, width as i32, height as i32) }
        } else {
            ptr::null_mut()
        };
        if memory_dc.is_null() || bitmap.is_null() {
            if !bitmap.is_null() {
                unsafe { DeleteObject(bitmap) };
            }
            if !memory_dc.is_null() {
                unsafe { DeleteDC(memory_dc) };
            }
            unsafe { ReleaseDC(ptr::null_mut(), screen_dc) };
            return Err("Windows could not allocate a screen capture buffer.".to_string());
        }
        let old_bitmap = unsafe { SelectObject(memory_dc, bitmap) };
        let copied = unsafe {
            BitBlt(
                memory_dc,
                0,
                0,
                width as i32,
                height as i32,
                screen_dc,
                monitor.rect.left,
                monitor.rect.top,
                SRCCOPY,
            )
        };
        if copied == 0 {
            unsafe {
                SelectObject(memory_dc, old_bitmap);
                DeleteObject(bitmap);
                DeleteDC(memory_dc);
                ReleaseDC(ptr::null_mut(), screen_dc);
            }
            return Err("Windows could not capture the selected display. Protected content may not be capturable.".to_string());
        }

        let mut info = BitmapInfo::default();
        info.header = BitmapInfoHeader {
            size: size_of::<BitmapInfoHeader>() as u32,
            width: width as i32,
            height: -(height as i32),
            planes: 1,
            bit_count: 32,
            compression: BI_RGB,
            size_image: width.saturating_mul(height).saturating_mul(4),
            ..BitmapInfoHeader::default()
        };
        let mut bgra = vec![0u8; info.header.size_image as usize];
        let rows = unsafe {
            GetDIBits(
                memory_dc,
                bitmap,
                0,
                height,
                bgra.as_mut_ptr() as *mut c_void,
                &mut info,
                DIB_RGB_COLORS,
            )
        };
        unsafe {
            SelectObject(memory_dc, old_bitmap);
            DeleteObject(bitmap);
            DeleteDC(memory_dc);
            ReleaseDC(ptr::null_mut(), screen_dc);
        }
        if rows == 0 {
            return Err("Windows could not read the captured screen image.".to_string());
        }

        let rgba: Vec<u8> = bgra
            .chunks_exact(4)
            .flat_map(|pixel| [pixel[2], pixel[1], pixel[0], 255])
            .collect();
        drop(bgra);
        let mut png_data = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut png_data, width, height);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder
                .write_header()
                .map_err(|e| format!("Could not encode the captured screen: {e}"))?;
            writer
                .write_image_data(&rgba)
                .map_err(|e| format!("Could not encode the captured screen: {e}"))?;
        }
        let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, png_data);
        Ok(super::ScreenCapture {
            display_id: display_id.to_string(),
            width,
            height,
            captured_at: format!(
                "{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs()
            ),
            data_url: format!("data:image/png;base64,{encoded}"),
        })
    }

    pub fn detect() -> Result<Vec<DetectedDisplay>, String> {
        let mut monitors = Vec::<MonitorRecord>::new();
        let success = unsafe {
            EnumDisplayMonitors(
                ptr::null_mut(),
                ptr::null(),
                Some(collect_monitor),
                &mut monitors as *mut _ as isize,
            )
        };
        if success == 0 {
            return Err("Windows could not enumerate connected displays.".to_string());
        }
        monitors.sort_by_key(|item| (item.rect.left, item.rect.top));
        let min_left = monitors
            .iter()
            .map(|item| item.rect.left)
            .min()
            .unwrap_or(0);
        let min_top = monitors.iter().map(|item| item.rect.top).min().unwrap_or(0);
        let max_right = monitors
            .iter()
            .map(|item| item.rect.right)
            .max()
            .unwrap_or(1);
        let max_bottom = monitors
            .iter()
            .map(|item| item.rect.bottom)
            .max()
            .unwrap_or(1);
        let total_width = (max_right - min_left).max(1) as f64;
        let total_height = (max_bottom - min_top).max(1) as f64;

        Ok(monitors.into_iter().enumerate().map(|(index, item)| {
            let (width, height) = dimensions(item.rect);
            let device_wide: Vec<u16> = item.device.encode_utf16().chain(std::iter::once(0)).collect();
            let mut current = blank_mode();
            let has_current = unsafe { EnumDisplaySettingsW(device_wide.as_ptr(), ENUM_CURRENT_SETTINGS, &mut current) } != 0;
            let pixel_width = if has_current && current.pels_width > 0 { current.pels_width } else { width };
            let pixel_height = if has_current && current.pels_height > 0 { current.pels_height } else { height };
            let refresh = if has_current { current.display_frequency } else { 0 };
            let resolution = format!("{pixel_width} × {pixel_height}");
            let orientation = if pixel_height > pixel_width { "portrait" } else { "landscape" }.to_string();

            let mut resolutions = BTreeSet::new();
            let mut refresh_rates = BTreeSet::new();
            for mode_index in 0..4096u32 {
                let mut mode = blank_mode();
                if unsafe { EnumDisplaySettingsW(device_wide.as_ptr(), mode_index, &mut mode) } == 0 {
                    break;
                }
                if mode.pels_width > 0 && mode.pels_height > 0 {
                    resolutions.insert(format!("{} × {}", mode.pels_width, mode.pels_height));
                }
                if mode.display_frequency > 1 {
                    refresh_rates.insert(mode.display_frequency);
                }
            }
            if resolutions.is_empty() { resolutions.insert(resolution.clone()); }
            if refresh > 1 { refresh_rates.insert(refresh); }

            let (mut dpi_x, mut dpi_y) = (96u32, 96u32);
            let dpi_result = unsafe { GetDpiForMonitor(item.handle, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) };
            let scale = if dpi_result >= 0 && dpi_x > 0 { (dpi_x * 100 + 48) / 96 } else { 100 };
            let device_key = item.device.clone();
            let number = index + 1;
            let short_name = format!("Display {number}");
            let monitor_name = friendly_name(&item.device);
            let pos_x = (((item.rect.left - min_left) as f64 / total_width) * 100.0).round() as i32;
            let pos_y = (((item.rect.top - min_top) as f64 / total_height) * 100.0).round() as i32;
            let pos_w = ((width as f64 / total_width) * 100.0).round() as u32;
            let pos_h = ((height as f64 / total_height) * 100.0).round() as u32;
            DetectedDisplay {
                id: format!("windows:{}", item.device),
                order: number as u32,
                name: format!("{monitor_name} ({short_name})"),
                short_name,
                device_key,
                connection: "connected".to_string(),
                is_primary: item.primary,
                resolution,
                refresh,
                orientation,
                scale,
                pos: DisplayPosition { x: pos_x, y: pos_y, w: pos_w, h: pos_h },
                supported_resolutions: resolutions.into_iter().collect(),
                supported_refresh_rates: refresh_rates.into_iter().collect(),
                adjustable: false,
                note: "Detected using the Windows Display Enumeration API. Display configuration is read-only.".to_string(),
            }
        }).collect())
    }
}

#[tauri::command]
pub fn detect_displays() -> Result<Vec<DetectedDisplay>, String> {
    #[cfg(windows)]
    {
        windows_api::detect()
    }
    #[cfg(not(windows))]
    {
        Err(
            "Native display detection is currently available in the Windows desktop app."
                .to_string(),
        )
    }
}

#[tauri::command]
pub fn capture_display(display_id: String) -> Result<ScreenCapture, String> {
    #[cfg(windows)]
    {
        windows_api::capture(&display_id)
    }
    #[cfg(not(windows))]
    {
        let _ = display_id;
        Err("Screen capture is currently available in the Windows desktop app.".to_string())
    }
}
