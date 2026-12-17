"use client";
import React from "react";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { App, ConfigProvider, theme } from "antd";

export default function Providers({ children }) {
  return (
    <AntdRegistry>
      <ConfigProvider
        theme={{
          algorithm: theme.darkAlgorithm,
          token: {
            colorPrimary: "#D2FF37",
            colorBgBase: "#111113",
            colorBgLayout: "#111113",
            colorBgContainer: "#1D1D22",
            colorBgElevated: "#25252C",
            colorText: "#F4F4F6",
            colorTextSecondary: "#A1A1AA",
            colorTextPlaceholder: "#9999A7",
            colorBorder: "#32323C",
            colorSplit: "#2A2A32",
            borderRadius: 14,
            controlHeight: 38,
            fontFamily: '"DM Sans Variable", sans-serif',
          },
          components: {
            Button: {
              primaryColor: "#111113",
              colorPrimaryHover: "#DEFF66",
              colorPrimaryActive: "#BCEB1E",
            },
            Modal: {
              contentBg: "#1D1D22",
              headerBg: "transparent",
              titleColor: "#F4F4F6",
            },
            Select: {
              selectorBg: "#18181D",
              optionSelectedBg: "#2E351A",
              optionSelectedColor: "#D2FF37",
              optionActiveBg: "#33313E",
              optionHeight: 40,
              optionPadding: "4px 9px",
              activeBorderColor: "#D2FF37",
              hoverBorderColor: "#6F6B7F",
              multipleItemBg: "#3B2645",
              multipleItemBorderColor: "#654276",
              multipleItemHeight: 28,
              activeOutlineColor: "transparent",
            },
            Input: {
              activeBg: "#1A1A20",
              hoverBg: "#1D1D23",
              activeBorderColor: "#D2FF37",
              hoverBorderColor: "#6F6B7F",
              activeShadow: "none",
            },
            Segmented: {
              trackBg: "#151519",
              itemColor: "#A1A1AA",
              itemHoverColor: "#F4F4F6",
              itemSelectedColor: "#111113",
              itemSelectedBg: "#D2FF37",
            },
          },
        }}
      >
        <App>{children}</App>
      </ConfigProvider>
    </AntdRegistry>
  );
}
