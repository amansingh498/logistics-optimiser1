#pragma once

#include <iostream>
#include <vector>
#include <string>
#include <functional>
#include <sstream>
#include <cmath>
#include <chrono>

namespace tdd {

struct TestCase {
    std::string name;
    std::function<void()> func;
};

class TestRegistry {
public:
    static TestRegistry& instance() {
        static TestRegistry reg;
        return reg;
    }

    void register_test(const std::string& name, std::function<void()> func) {
        tests_.push_back({name, func});
    }

    int run_all() {
        int passed = 0;
        int failed = 0;

        std::cout << "\n============================================================\n";
        std::cout << "                  C++ TDD TEST RUNNER                       \n";
        std::cout << "============================================================\n\n";

        auto start_total = std::chrono::high_resolution_clock::now();

        for (const auto& test : tests_) {
            std::cout << "[ RUN      ] " << test.name << std::endl;
            auto t0 = std::chrono::high_resolution_clock::now();
            try {
                test.func();
                auto t1 = std::chrono::high_resolution_clock::now();
                double ms = std::chrono::duration<double, std::milli>(t1 - t0).count();
                std::cout << "[       OK ] " << test.name << " (" << ms << " ms)\n";
                passed++;
            } catch (const std::exception& ex) {
                std::cout << "[  FAILED  ] " << test.name << "\n";
                std::cout << "             Exception: " << ex.what() << "\n";
                failed++;
            } catch (...) {
                std::cout << "[  FAILED  ] " << test.name << "\n";
                std::cout << "             Unknown non-std exception thrown\n";
                failed++;
            }
        }

        auto end_total = std::chrono::high_resolution_clock::now();
        double total_ms = std::chrono::duration<double, std::milli>(end_total - start_total).count();

        std::cout << "\n------------------------------------------------------------\n";
        std::cout << "TEST RESULTS: " << passed << " PASSED, " << failed << " FAILED (" 
                  << tests_.size() << " total) in " << total_ms << " ms\n";
        std::cout << "------------------------------------------------------------\n";

        if (failed == 0) {
            std::cout << "OVERALL STATUS: ALL TESTS PASSED ✓\n\n";
        } else {
            std::cout << "OVERALL STATUS: TESTS FAILED ✗\n\n";
        }

        return failed;
    }

private:
    std::vector<TestCase> tests_;
};

struct TestRegistrar {
    TestRegistrar(const std::string& name, std::function<void()> func) {
        TestRegistry::instance().register_test(name, func);
    }
};

class AssertionException : public std::exception {
public:
    explicit AssertionException(std::string msg) : msg_(std::move(msg)) {}
    const char* what() const noexcept override { return msg_.c_str(); }
private:
    std::string msg_;
};

inline void fail(const std::string& file, int line, const std::string& msg) {
    std::ostringstream oss;
    oss << file << ":" << line << " -> " << msg;
    throw AssertionException(oss.str());
}

} // namespace tdd

#define TDD_CONCAT_INNER(a, b) a##b
#define TDD_CONCAT(a, b) TDD_CONCAT_INNER(a, b)

#define TEST_CASE(name) \
    static void TDD_CONCAT(test_func_, __LINE__)(); \
    static ::tdd::TestRegistrar TDD_CONCAT(test_reg_, __LINE__)(name, TDD_CONCAT(test_func_, __LINE__)); \
    static void TDD_CONCAT(test_func_, __LINE__)()

#define ASSERT_TRUE(expr) \
    do { \
        if (!(expr)) { \
            ::tdd::fail(__FILE__, __LINE__, "ASSERT_TRUE(" #expr ") failed"); \
        } \
    } while (0)

#define ASSERT_FALSE(expr) \
    do { \
        if (expr) { \
            ::tdd::fail(__FILE__, __LINE__, "ASSERT_FALSE(" #expr ") failed"); \
        } \
    } while (0)

#define ASSERT_EQ(a, b) \
    do { \
        if (!((a) == (b))) { \
            std::ostringstream _oss; \
            _oss << "ASSERT_EQ(" #a ", " #b ") failed: [" << (a) << "] != [" << (b) << "]"; \
            ::tdd::fail(__FILE__, __LINE__, _oss.str()); \
        } \
    } while (0)

#define ASSERT_NE(a, b) \
    do { \
        if ((a) == (b)) { \
            std::ostringstream _oss; \
            _oss << "ASSERT_NE(" #a ", " #b ") failed: values are equal [" << (a) << "]"; \
            ::tdd::fail(__FILE__, __LINE__, _oss.str()); \
        } \
    } while (0)

#define ASSERT_NEAR(a, b, eps) \
    do { \
        if (std::abs((a) - (b)) > (eps)) { \
            std::ostringstream _oss; \
            _oss << "ASSERT_NEAR(" #a ", " #b ", " #eps ") failed: |" << (a) << " - " << (b) \
                 << "| = " << std::abs((a) - (b)) << " > " << (eps); \
            ::tdd::fail(__FILE__, __LINE__, _oss.str()); \
        } \
    } while (0)

#define ASSERT_THROWS(expr, ExceptionType) \
    do { \
        bool _threw = false; \
        try { \
            (expr); \
        } catch (const ExceptionType&) { \
            _threw = true; \
        } catch (...) { \
            ::tdd::fail(__FILE__, __LINE__, "ASSERT_THROWS(" #expr ", " #ExceptionType ") threw an unexpected exception type"); \
        } \
        if (!_threw) { \
            ::tdd::fail(__FILE__, __LINE__, "ASSERT_THROWS(" #expr ", " #ExceptionType ") did not throw any exception"); \
        } \
    } while (0)
