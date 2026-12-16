// 탭 바. 선택된 탭 아래로 인디케이터(2px 막대)를 옮기고, 선택된 탭이 가운데 오도록 스크롤한다.
(function () {
  const { createElement: h, useLayoutEffect, useRef } = React;

  function TabBar({ active, tabs, onSelect }) {
    const barRef = useRef(null);
    const indicatorRef = useRef(null);
    const tabRefs = useRef([]);

    // 탭 목록이 바뀔 때만 위치를 재서 기억해 둔다
    const positions = useRef([]);
    useLayoutEffect(() => {
      positions.current = tabRefs.current.map(tab => ({ left: tab.offsetLeft, width: tab.offsetWidth }));
    }, [tabs]);

    useLayoutEffect(() => {
      const bar = barRef.current;
      const { left, width } = positions.current[active];

      const center = left + width / 2 - bar.clientWidth / 2;
      bar.scrollTo({ left: center, behavior: 'smooth' });
      indicatorRef.current.style.transform = `translateX(${left}px) scaleX(${width})`;
    }, [active, tabs]);

    return h(
      'div',
      { ref: barRef, className: 'bar' },
      h(
        'div',
        { className: 'tabs', role: 'tablist' },
        tabs.map((label, index) =>
          h(
            'a',
            {
              key: label,
              ref: node => {
                tabRefs.current[index] = node;
              },
              className: 'tab',
              role: 'tab',
              'aria-selected': active === index,
              onClick: () => onSelect(index),
            },
            h('span', { className: 'label' }, label),
          ),
        ),
        h('span', { ref: indicatorRef, className: 'indicator', 'aria-hidden': true }),
      ),
    );
  }

  window.TabBar = TabBar;
})();
