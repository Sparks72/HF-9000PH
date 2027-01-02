/* stand-in: everything runs in one thread */
#pragma once
#include <mutex>
struct audio_spin_mutex { void lock() noexcept {} void unlock() noexcept {} bool try_lock() noexcept { return true; } };
