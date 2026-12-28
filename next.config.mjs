/** @type {import('next').NextConfig} */
const nextConfig = {
    webpack: (config) => {
        // Avoid readlink() calls that return EISDIR on Windows exFAT volumes
        config.resolve.symlinks = false;
        return config;
    },
    async rewrites() {
        return [
            {
                source: '/train1/upload_only.php',
                destination: '/api/camera/upload',
            },
        ];
    },
    async headers() {
        return [
            {
                source: "/api/camera/:path*",
                headers: [
                    { key: "Access-Control-Allow-Credentials", value: "true" },
                    { key: "Access-Control-Allow-Origin", value: "*" },
                    { key: "Access-Control-Allow-Methods", value: "GET,OPTIONS,PATCH,DELETE,POST,PUT" },
                    { key: "Access-Control-Allow-Headers", value: "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, X-Camera-Token, Authorization" },
                ]
            }
        ]
    }
};

export default nextConfig;
